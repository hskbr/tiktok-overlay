import { unzipSync } from "fflate";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
const NATIVE_EFFECTS = new Set(["explosao", "energia", "confete", "neon", "fogo"]);
const MAX_ZIP = 15 * 1024 * 1024;
const MAX_UNPACKED = 80 * 1024 * 1024;
const MAX_FILES = 2500;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...headers } });
}
function originAllowed(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  const allowed = String(env.ALLOWED_ORIGIN || "").split(",").map(x => x.trim()).filter(Boolean);
  return allowed.includes(origin);
}
function cors(request, env) {
  const origin = request.headers.get("Origin");
  const headers = { "Vary": "Origin", "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS", "Access-Control-Allow-Headers": "Authorization,Content-Type,X-Package-Name", "Access-Control-Max-Age": "86400" };
  if (origin && originAllowed(request, env)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}
function b64u(bytes) {
  let s = ""; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function unb64u(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/"); s += "=".repeat((4 - s.length % 4) % 4);
  const raw = atob(s); return Uint8Array.from(raw, c => c.charCodeAt(0));
}
async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function createToken(env) {
  const payload = b64u(new TextEncoder().encode(JSON.stringify({ sub: "admin", exp: Math.floor(Date.now() / 1000) + 8 * 60 * 60 })));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(env.SESSION_SECRET), new TextEncoder().encode(payload));
  return payload + "." + b64u(sig);
}
async function validToken(request, env) {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return false;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(env.SESSION_SECRET), unb64u(signature), new TextEncoder().encode(payload));
    if (!ok) return false;
    const data = JSON.parse(new TextDecoder().decode(unb64u(payload)));
    return data.sub === "admin" && data.exp > Math.floor(Date.now() / 1000);
  } catch { return false; }
}
async function requireAdmin(request, env) {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return json({ error: "Configure ADMIN_PASSWORD e SESSION_SECRET nos secrets do Worker." }, 503);
  if (!(await validToken(request, env))) return json({ error: "Não autorizado. Entre novamente como administrador." }, 401);
  return null;
}
async function sha256(text) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, "0")).join("");
}
function safePath(path) {
  const p = String(path || "").replace(/\\/g, "/");
  if (!p || p.startsWith("/") || p.includes(":") || p.split("/").some(x => !x || x === "." || x === ".." || /[<>"|?*]/.test(x) || x.endsWith(".") || x.endsWith(" "))) throw new Error("Caminho inseguro no ZIP.");
  return p;
}
function slug(value) {
  return String(value || "pacote").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 42) || "pacote";
}
function contentType(path) {
  const ext = path.split(".").pop().toLowerCase();
  return ({ html:"text/html; charset=utf-8", js:"text/javascript; charset=utf-8", css:"text/css; charset=utf-8", json:"application/json; charset=utf-8", png:"image/png", jpg:"image/jpeg", jpeg:"image/jpeg", webp:"image/webp", gif:"image/gif", svg:"image/svg+xml", webm:"video/webm", mp4:"video/mp4", woff2:"font/woff2" })[ext] || "application/octet-stream";
}
function validateManifest(manifest, files) {
  if (!manifest || manifest.schema_version !== 1 || !manifest.package || !manifest.runtime || !Array.isArray(manifest.animations)) throw new Error("manifest.json incompatível: esperado Overlay Package schema v1.");
  const p = manifest.package, r = manifest.runtime;
  if (!/^[a-z0-9][a-z0-9-]{1,41}$/.test(String(p.id || "")) || !p.name || !p.version) throw new Error("package.id, package.name e package.version são obrigatórios e precisam ser válidos.");
  if (r.type !== "postmessage-overlay" || !r.entry || !/^[A-Za-z0-9._-]{3,80}$/.test(String(r.message_type || ""))) throw new Error("runtime inválido. Use postmessage-overlay e message_type válido.");
  const entry = safePath(r.entry);
  const runtimeBytes = files.get(entry);
  if (!runtimeBytes) throw new Error("runtime.entry não existe no ZIP: " + entry);
  if (runtimeBytes.length > 10 * 1024 * 1024) throw new Error("HTML de runtime excede 10 MB.");
  const runtime = new TextDecoder().decode(runtimeBytes);
  if (!runtime.includes("addEventListener('message'") && !runtime.includes('addEventListener("message"')) throw new Error("Runtime precisa escutar window message.");
  if (!runtime.includes(r.message_type)) throw new Error("runtime.message_type não foi encontrado no HTML principal.");
  if (!manifest.animations.length || manifest.animations.length > 250) throw new Error("O pacote precisa ter de 1 a 250 animações.");
  const seen = new Set();
  const animations = manifest.animations.map(a => {
    if (!a || !/^[A-Za-z0-9_-]{1,64}$/.test(String(a.id || "")) || seen.has(a.id) || !a.name || !a.category || !a.trigger_id) throw new Error("Animação com id, nome, categoria ou trigger_id inválido/duplicado.");
    seen.add(a.id);
    const duration = Number(a.duration);
    if (!Number.isFinite(duration) || duration < .5 || duration > 30) throw new Error("Duração deve estar entre 0,5 e 30 segundos.");
    const source = a.source_html ? safePath(a.source_html) : null;
    const preview = a.preview ? safePath(a.preview) : null;
    if (source && !files.has(source)) throw new Error("source_html não encontrado: " + source);
    if (preview && !files.has(preview)) throw new Error("preview não encontrado: " + preview);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(a.trigger_id))) throw new Error("trigger_id inválido.");
    return { id:String(a.id), name:String(a.name).slice(0,80), category:String(a.category).slice(0,40), duration, trigger_id:String(a.trigger_id), source_html:source, preview };
  });
  return { id:slug(p.id), name:String(p.name).slice(0,80), version:String(p.version).slice(0,30), runtime_entry:entry, message_type:r.message_type, animations };
}
async function importZip(request, env) {
  const len = Number(request.headers.get("Content-Length") || 0);
  if (len > MAX_ZIP) throw new Error("ZIP maior que 15 MB.");
  const buffer = new Uint8Array(await request.arrayBuffer());
  if (buffer.length > MAX_ZIP) throw new Error("ZIP maior que 15 MB.");
  let unzipped;
  try { unzipped = unzipSync(buffer); } catch { throw new Error("Não foi possível abrir o ZIP. Verifique se o arquivo está íntegro."); }
  const entries = Object.entries(unzipped).filter(([name]) => !name.endsWith("/"));
  if (!entries.length || entries.length > MAX_FILES) throw new Error("Número de arquivos inválido (máximo 2.500).");
  let total = 0; const normalized = new Map();
  for (const [name, bytes] of entries) {
    const safe = safePath(name);
    total += bytes.length;
    if (total > MAX_UNPACKED) throw new Error("ZIP descompactado excede 80 MB.");
    normalized.set(safe, bytes);
  }
  const manifests = [...normalized.keys()].filter(k => k.split("/").pop() === "manifest.json");
  if (manifests.length !== 1) throw new Error("O ZIP precisa conter exatamente um manifest.json.");
  const manifestPath = manifests[0], prefix = manifestPath.includes("/") ? manifestPath.slice(0, manifestPath.lastIndexOf("/") + 1) : "";
  const packageFiles = new Map();
  for (const [key, bytes] of normalized) {
    if (!key.startsWith(prefix)) continue;
    const relative = key.slice(prefix.length);
    if (relative) packageFiles.set(relative, bytes);
  }
  let manifest;
  try { manifest = JSON.parse(new TextDecoder().decode(packageFiles.get("manifest.json"))); } catch { throw new Error("manifest.json não contém JSON válido."); }
  const pkg = validateManifest(manifest, packageFiles);
  let id = pkg.id;
  const exists = await env.DB.prepare("SELECT id FROM packages WHERE id = ?").bind(id).first();
  if (exists) id = `${id}-${crypto.randomUUID().slice(0,5)}`;
  const uploaded = [];
  try {
    for (const [path, bytes] of packageFiles) {
      const key = `packages/${id}/${path}`;
      await env.PACKAGES.put(key, bytes, { httpMetadata: { contentType: contentType(path), cacheControl: "public, max-age=31536000, immutable" } });
      uploaded.push(key);
    }
    const now = new Date().toISOString();
    const statements = [env.DB.prepare("INSERT INTO packages (id,name,version,runtime_entry,message_type,animation_count,created_at) VALUES (?,?,?,?,?,?,?)").bind(id,pkg.name,pkg.version,pkg.runtime_entry,pkg.message_type,pkg.animations.length,now)];
    for (const a of pkg.animations) statements.push(env.DB.prepare("INSERT INTO animations (package_id,id,name,category,duration,trigger_id,source_html,preview) VALUES (?,?,?,?,?,?,?,?)").bind(id,a.id,a.name,a.category,a.duration,a.trigger_id,a.source_html,a.preview));
    statements.push(env.DB.prepare("INSERT INTO admin_audit (action,package_id,created_at) VALUES (?,?,?)").bind("package.import",id,now));
    await env.DB.batch(statements);
  } catch (e) {
    if (uploaded.length) await env.PACKAGES.delete(uploaded).catch(()=>{});
    throw e;
  }
  return { package: { id, name:pkg.name, version:pkg.version }, animation_count:pkg.animations.length };
}
async function deletePackage(id, env) {
  const found = await env.DB.prepare("SELECT id FROM packages WHERE id = ?").bind(id).first();
  if (!found) return false;
  let cursor;
  do {
    const page = await env.PACKAGES.list({ prefix:`packages/${id}/`, cursor, limit:1000 });
    if (page.objects.length) await env.PACKAGES.delete(page.objects.map(x=>x.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM animations WHERE package_id = ?").bind(id),
    env.DB.prepare("DELETE FROM packages WHERE id = ?").bind(id),
    env.DB.prepare("INSERT INTO admin_audit (action,package_id,created_at) VALUES (?,?,?)").bind("package.delete",id,new Date().toISOString())
  ]);
  return true;
}
async function broadcast(env, payload) {
  const id = env.HUB.idFromName("global-overlay");
  const stub = env.HUB.get(id);
  const response = await stub.fetch("https://hub.internal/broadcast", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(payload) });
  if (!response.ok) throw new Error("Não foi possível enviar o comando ao overlay.");
}
/* ===== LivePix ===== */
async function hmacHex(secret, data) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), {name:"HMAC", hash:"SHA-256"}, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, data);
  return [...new Uint8Array(sig)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
async function livepixVerify(request, env, rawBody) {
  const secret = env.LIVEPIX_WEBHOOK_SECRET || "";
  if (!secret) return true;
  const url = new URL(request.url);
  if (url.searchParams.get("key") === secret) return true;
  const sig = request.headers.get("x-livepix-signature") || request.headers.get("x-hub-signature") || request.headers.get("signature") || "";
  if (!sig) return false;
  const expected = await hmacHex(secret, rawBody);
  return sig.replace(/^sha256=/,"").toLowerCase() === expected;
}
function livepixAmountFromBody(body) {
  const reais = body?.donation?.amount ?? body?.data?.amount ?? body?.message?.amount;
  if (reais != null) { const n = Number(reais); if (Number.isFinite(n) && n > 0) return Math.round(n*100); }
  const cents = body?.resource?.amount ?? body?.payment?.amount;
  if (cents != null) { const n = Number(cents); if (Number.isFinite(n) && n > 0) return Math.round(n); }
  const generic = body?.amount;
  if (generic != null) { const n = Number(generic); if (Number.isFinite(n) && n > 0) return n >= 100 ? Math.round(n) : Math.round(n*100); }
  return null;
}
function livepixDonorFromBody(body) {
  return String(body?.donation?.sender ?? body?.data?.sender ?? body?.sender?.name ?? body?.user?.displayName ?? body?.donor ?? body?.data?.username ?? "").slice(0,80) || null;
}
async function livepixLookupAmount(env, paymentId) {
  const cid = env.LIVEPIX_CLIENT_ID, csec = env.LIVEPIX_CLIENT_SECRET;
  if (!cid || !csec || !paymentId) return null;
  try {
    const tokenRes = await fetch("https://oauth.livepix.gg/oauth2/token", {method:"POST", headers:{"Content-Type":"application/x-www-form-urlencoded"}, body:new URLSearchParams({grant_type:"client_credentials", client_id:cid, client_secret:csec, scope:"payments:read messages:read"})});
    if (!tokenRes.ok) return null;
    const {access_token} = await tokenRes.json();
    if (!access_token) return null;
    const r = await fetch("https://api.livepix.gg/v2/payments/"+encodeURIComponent(paymentId), {headers:{Authorization:"Bearer "+access_token}});
    if (!r.ok) return null;
    const d = await r.json();
    const amt = d?.data?.amount ?? d?.amount;
    return Number.isFinite(Number(amt)) ? Math.round(Number(amt)) : null;
  } catch { return null; }
}
async function triggerItemFromTier(env, tier) {
  if (!tier) return null;
  if (tier.kind === "native" && NATIVE_EFFECTS.has(String(tier.effect))) return { efeito:String(tier.effect) };
  if (tier.kind === "library") {
    const row = await env.DB.prepare("SELECT a.package_id,a.trigger_id,a.duration,p.runtime_entry,p.message_type FROM animations a JOIN packages p ON p.id=a.package_id WHERE a.package_id=? AND a.id=?").bind(String(tier.package_id||""),String(tier.animation_id||"")).first();
    if (!row) return null;
    return { biblioteca:true,pacote_id:row.package_id,runtime_entry:row.runtime_entry,message_type:row.message_type,animacao_id:row.trigger_id,duracao:row.duration };
  }
  return null;
}
async function livepixFindTier(env, amountCents) {
  if (amountCents == null) return env.DB.prepare("SELECT * FROM livepix_triggers WHERE enabled=1 ORDER BY min_amount_cents ASC LIMIT 1").first();
  return env.DB.prepare("SELECT * FROM livepix_triggers WHERE enabled=1 AND min_amount_cents<=? ORDER BY min_amount_cents DESC LIMIT 1").bind(amountCents).first();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/ws") {
      if (request.method !== "GET") return new Response("Method not allowed", {status:405});
      if (!originAllowed(request, env)) return new Response("Origin não permitido", {status:403});
      const id = env.HUB.idFromName("global-overlay");
      return env.HUB.get(id).fetch(request);
    }
    if (url.pathname.startsWith("/media/")) {
      const parts = url.pathname.slice(7).split("/").map(decodeURIComponent);
      if (parts.length < 2 || parts.some(p => !p || p === "." || p === "..")) return new Response("Not found", {status:404});
      const [packageId, ...rest] = parts;
      if (!/^[a-z0-9-]{2,50}$/.test(packageId)) return new Response("Not found",{status:404});
      let safeRest;
      try { safeRest = safePath(rest.join("/")); } catch { return new Response("Not found",{status:404}); }
      const object = await env.PACKAGES.get(`packages/${packageId}/${safeRest}`);
      if (!object) return new Response("Not found", {status:404});
      const path = rest.join("/");
      const headers = new Headers({ "content-type": object.httpMetadata?.contentType || contentType(path), "cache-control":"public, max-age=86400", "x-content-type-options":"nosniff", "access-control-allow-origin":"*" });
      if (path.toLowerCase().endsWith(".html")) {
        headers.set("content-security-policy", "default-src 'none'; script-src 'unsafe-inline' 'self'; style-src 'unsafe-inline' 'self'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'none'; frame-ancestors *");
        headers.set("cache-control", "public, max-age=3600");
      }
      return new Response(object.body, {headers});
    }
    const headers = cors(request, env);
    if (request.method === "OPTIONS") return new Response(null,{status:204,headers});
    if (url.pathname.startsWith("/api/") && !originAllowed(request, env)) return json({error:"Origem não autorizada."},403,headers);
    try {
      if (url.pathname === "/api/health") return json({ok:true,service:"arena-live-hub-api",database:!!env.DB,storage:!!env.PACKAGES,realtime:!!env.HUB},200,headers);
      if (url.pathname === "/api/status" && request.method === "GET") {
        const denied = await requireAdmin(request,env); if (denied) return new Response(denied.body,{status:denied.status,headers:{...Object.fromEntries(denied.headers),...headers}});
        const id = env.HUB.idFromName("global-overlay");
        const r = await env.HUB.get(id).fetch("https://hub.internal/__status");
        const d = await r.json().catch(()=>({sockets:0}));
        return json({overlay_online:(d.sockets||0)>0,overlays:d.sockets||0},200,headers);
      }
      if (url.pathname === "/api/auth/login" && request.method === "POST") {
        if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return json({error:"O administrador ainda não foi configurado no Cloudflare."},503,headers);
        const ip = request.headers.get("CF-Connecting-IP") || "unknown"; const ipHash = await sha256(ip);
        const now = Math.floor(Date.now()/1000); const attempt = await env.DB.prepare("SELECT attempts,window_start FROM login_attempts WHERE ip_hash=?").bind(ipHash).first();
        if (attempt && now - attempt.window_start < 900 && attempt.attempts >= 6) return json({error:"Muitas tentativas. Aguarde 15 minutos."},429,headers);
        const body = await request.json().catch(()=>({}));
        const supplied = String(body.password || "");
        const [suppliedHash, expectedHash] = await Promise.all([sha256(supplied), sha256(env.ADMIN_PASSWORD)]);
        let diff = suppliedHash.length ^ expectedHash.length;
        for (let i = 0; i < Math.max(suppliedHash.length, expectedHash.length); i++) diff |= (suppliedHash.charCodeAt(i) || 0) ^ (expectedHash.charCodeAt(i) || 0);
        const ok = supplied.length <= 256 && diff === 0;
        if (!ok) {
          if (!attempt || now - attempt.window_start >= 900) await env.DB.prepare("INSERT INTO login_attempts(ip_hash,attempts,window_start) VALUES(?,1,?) ON CONFLICT(ip_hash) DO UPDATE SET attempts=1,window_start=excluded.window_start").bind(ipHash,now).run();
          else await env.DB.prepare("UPDATE login_attempts SET attempts=attempts+1 WHERE ip_hash=?").bind(ipHash).run();
          return json({error:"Senha incorreta."},401,headers);
        }
        await env.DB.prepare("DELETE FROM login_attempts WHERE ip_hash=?").bind(ipHash).run();
        return json({token:await createToken(env),expires_in:28800},200,headers);
      }
      if (url.pathname === "/api/auth/me" && request.method === "GET") {
        const denied = await requireAdmin(request,env); if (denied) return new Response(denied.body,{status:denied.status,headers:{...Object.fromEntries(denied.headers),...headers}});
        return json({authenticated:true,role:"master"},200,headers);
      }
      if (url.pathname === "/api/catalog" && request.method === "GET") {
        const [packages, animations] = await Promise.all([
          env.DB.prepare("SELECT id,name,version,animation_count,created_at FROM packages ORDER BY created_at DESC").all(),
          env.DB.prepare("SELECT a.package_id,a.id,a.name,a.category,a.duration,a.trigger_id,a.preview,p.name AS package_name,p.runtime_entry,p.message_type FROM animations a JOIN packages p ON p.id=a.package_id ORDER BY p.created_at DESC,a.name").all()
        ]);
        return json({packages:packages.results||[],animations:(animations.results||[]).map(a=>({...a,animation_id:a.id}))},200,headers);
      }
      if (url.pathname === "/api/thumb" && request.method === "GET") {
        const category = String(url.searchParams.get("category") || "");
        const icon = String(url.searchParams.get("icon") || "").toLowerCase();
        const EMOJI = {explosao:"💥",energia:"⚡",confete:"🎉",neon:"💍",fogo:"🔥",gol:"⚽","bola-de-fogo":"🔥","gol-de-bicicleta":"🚲",defesa:"🧤","cartao-vermelho":"🟥","bola-na-trave":"🥅",trofeu:"🏆","explosao-da-torcida":"🎇",baleia:"🐳",leao:"🦁",galaxia:"🪐",universo:"🚀",rosa:"🌹",coracao:"💗","coracao-com-as-maos":"🫶","carro-esportivo":"🏎️","gato-rico-bilionario":"🤑","gato-rico-fortuna":"💰","gato-rico-desafio":"🐱","gato-rico-reino":"👑","gato-rico-imperador":"🪙","gato-rico-troco":"🪙"};
        let e = EMOJI[icon] || "";
        const cat = category.toLowerCase();
        if (!e) e = cat.includes("futebol") ? "⚽" : cat.includes("presente") ? "🎁" : cat.includes("desafio") ? "🎯" : cat.includes("nativo") ? "✨" : "✨";
        const [c1,c2] = cat.includes("presente") ? ["#3b1140","#7c2d12"] : cat.includes("desafio") ? ["#2e2305","#8a6d1a"] : cat.includes("nativo") ? ["#0b2a3d","#1e3a5f"] : ["#0b3d2e","#14532d"];
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320"><defs><radialGradient id="g" cx="50%" cy="42%" r="75%"><stop offset="0%" stop-color="${c2}"/><stop offset="100%" stop-color="${c1}"/></radialGradient></defs><rect width="320" height="320" fill="url(#g)"/><circle cx="160" cy="150" r="86" fill="none" stroke="#ffffff22" stroke-width="2"/><circle cx="160" cy="150" r="64" fill="none" stroke="#ffffff14" stroke-width="2"/><text x="160" y="188" font-size="104" text-anchor="middle">${e}</text></svg>`;
        const h = new Headers(headers); h.set("content-type","image/svg+xml"); h.set("cache-control","public, max-age=86400");
        return new Response(svg,{headers:h});
      }
      if (url.pathname === "/api/trigger" && request.method === "POST") {
        const denied = await requireAdmin(request,env); if (denied) return new Response(denied.body,{status:denied.status,headers:{...Object.fromEntries(denied.headers),...headers}});
        const body = await request.json().catch(()=>({})); let item;
        if (body.kind === "native" && NATIVE_EFFECTS.has(String(body.effect))) item = { efeito:String(body.effect) };
        else if (body.kind === "library") {
          const row = await env.DB.prepare("SELECT a.package_id,a.trigger_id,a.duration,p.runtime_entry,p.message_type FROM animations a JOIN packages p ON p.id=a.package_id WHERE a.package_id=? AND a.id=?").bind(String(body.package_id||""),String(body.animation_id||"")).first();
          if (!row) return json({error:"Animação não encontrada na biblioteca."},404,headers);
          item = { biblioteca:true,pacote_id:row.package_id,runtime_entry:row.runtime_entry,message_type:row.message_type,animacao_id:row.trigger_id,duracao:row.duration };
        } else return json({error:"Comando de animação inválido."},400,headers);
        await broadcast(env,{type:"play",item});
        return json({sent:true},200,headers);
      }
      if (url.pathname === "/api/clear" && request.method === "POST") {
        const denied = await requireAdmin(request,env); if (denied) return new Response(denied.body,{status:denied.status,headers:{...Object.fromEntries(denied.headers),...headers}});
        await broadcast(env,{type:"clear"}); return json({sent:true},200,headers);
      }
      if (url.pathname === "/api/admin/packages" && request.method === "GET") {
        const denied = await requireAdmin(request,env); if (denied) return new Response(denied.body,{status:denied.status,headers:{...Object.fromEntries(denied.headers),...headers}});
        const r = await env.DB.prepare("SELECT id,name,version,animation_count,created_at FROM packages ORDER BY created_at DESC").all();
        return json({packages:r.results||[]},200,headers);
      }
      if (url.pathname === "/api/admin/packages" && request.method === "POST") {
        const denied = await requireAdmin(request,env); if (denied) return new Response(denied.body,{status:denied.status,headers:{...Object.fromEntries(denied.headers),...headers}});
        const result = await importZip(request,env); return json(result,201,headers);
      }
      const deleteMatch = url.pathname.match(/^\/api\/admin\/packages\/([a-z0-9-]{2,50})$/);
      if (deleteMatch && request.method === "DELETE") {
        const denied = await requireAdmin(request,env); if (denied) return new Response(denied.body,{status:denied.status,headers:{...Object.fromEntries(denied.headers),...headers}});
        const ok = await deletePackage(deleteMatch[1],env); return ok ? json({deleted:true},200,headers) : json({error:"Pacote não encontrado."},404,headers);
      }
      if (url.pathname === "/api/webhooks/livepix" && request.method === "POST") {
        const raw = new Uint8Array(await request.arrayBuffer());
        let body; try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { return json({error:"JSON inválido."},400,headers); }
        if (!(await livepixVerify(request, env, raw))) return json({error:"Não autorizado."},401,headers);
        const resourceId = String(body?.resource?.id || body?.donation?.id || body?.data?.id || body?.id || crypto.randomUUID());
        const type = String(body?.resource?.type || body?.event || body?.type || "payment");
        if (type !== "payment" && type !== "new") return json({message:"Evento ignorado.", ignored:type},200,headers);
        const seen = await env.DB.prepare("SELECT id FROM livepix_events WHERE id=?").bind(resourceId).first();
        if (seen) return json({message:"Event processed successfully",duplicate:true},200,headers);
        const enabledRow = await env.DB.prepare("SELECT value FROM settings WHERE key='livepix_enabled'").first();
        const enabled = enabledRow ? enabledRow.value !== "0" : true;
        let amountCents = livepixAmountFromBody(body);
        if (amountCents == null) amountCents = await livepixLookupAmount(env, resourceId);
        const donor = livepixDonorFromBody(body);
        const now = new Date().toISOString();
        let effectSent = null, skipped = null;
        if (!enabled) skipped = "disabled";
        else {
          const tier = await livepixFindTier(env, amountCents);
          if (!tier) skipped = "no_tier";
          else {
            const last = await env.DB.prepare("SELECT created_at FROM livepix_events WHERE effect_sent IS NOT NULL ORDER BY created_at DESC LIMIT 1").first();
            if (last && Date.now() - Date.parse(last.created_at) < 3000) skipped = "cooldown";
            else {
              const item = await triggerItemFromTier(env, tier);
              if (!item) skipped = "effect_missing";
              else { if (donor) item.doador = donor; if (amountCents != null) item.valor_centavos = amountCents; await broadcast(env,{type:"play",item}); effectSent = tier.label || tier.effect || tier.animation_id; }
            }
          }
        }
        await env.DB.prepare("INSERT INTO livepix_events (id,type,amount_cents,donor,effect_sent,created_at) VALUES (?,?,?,?,?,?)").bind(resourceId,type,amountCents,donor,effectSent,now).run();
        return json({message:"Event processed successfully",amount_cents:amountCents,effect_sent:effectSent,skipped},200,headers);
      }
      if (url.pathname === "/api/webhooks/livepix") return json({error:"Use POST."},405,headers);
      if (url.pathname === "/api/admin/livepix/settings" && request.method === "GET") {
        const denied = await requireAdmin(request,env); if (denied) return new Response(denied.body,{status:denied.status,headers:{...Object.fromEntries(denied.headers),...headers}});
        const row = await env.DB.prepare("SELECT value FROM settings WHERE key='livepix_enabled'").first();
        return json({enabled: row ? row.value !== "0" : true},200,headers);
      }
      if (url.pathname === "/api/admin/livepix/settings" && request.method === "POST") {
        const denied = await requireAdmin(request,env); if (denied) return new Response(denied.body,{status:denied.status,headers:{...Object.fromEntries(denied.headers),...headers}});
        const b = await request.json().catch(()=>({}));
        const enabled = b.enabled !== false && b.enabled !== 0 && b.enabled !== "0";
        await env.DB.prepare("INSERT INTO settings(key,value) VALUES('livepix_enabled',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(enabled ? "1" : "0").run();
        return json({enabled},200,headers);
      }
      if (url.pathname === "/api/admin/livepix/triggers" && request.method === "GET") {
        const denied = await requireAdmin(request,env); if (denied) return new Response(denied.body,{status:denied.status,headers:{...Object.fromEntries(denied.headers),...headers}});
        const r = await env.DB.prepare("SELECT * FROM livepix_triggers ORDER BY min_amount_cents ASC").all();
        return json({triggers:r.results||[]},200,headers);
      }
      if (url.pathname === "/api/admin/livepix/triggers" && request.method === "POST") {
        const denied = await requireAdmin(request,env); if (denied) return new Response(denied.body,{status:denied.status,headers:{...Object.fromEntries(denied.headers),...headers}});
        const b = await request.json().catch(()=>({}));
        const minCents = Math.round(Number(b.min_amount_cents));
        if (!Number.isFinite(minCents) || minCents < 0) return json({error:"Valor mínimo inválido."},400,headers);
        let kind = String(b.kind||""), effect = null, packageId = null, animationId = null;
        if (kind === "native") { if (!NATIVE_EFFECTS.has(String(b.effect))) return json({error:"Efeito nativo inválido."},400,headers); effect = String(b.effect); }
        else if (kind === "library") { if (!b.package_id || !b.animation_id) return json({error:"Escolha uma animação da biblioteca."},400,headers); packageId = String(b.package_id); animationId = String(b.animation_id); }
        else return json({error:"Tipo de gatilho inválido."},400,headers);
        const label = String(b.label||"").slice(0,80) || null;
        const enabled = b.enabled === false || b.enabled === 0 ? 0 : 1;
        const r = await env.DB.prepare("INSERT INTO livepix_triggers (min_amount_cents,kind,effect,package_id,animation_id,label,enabled,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(minCents,kind,effect,packageId,animationId,label,enabled,new Date().toISOString()).run();
        await env.DB.prepare("INSERT INTO admin_audit (action,package_id,created_at) VALUES (?,?,?)").bind("livepix.trigger.create","livepix-trigger:"+r.meta.last_row_id,new Date().toISOString()).run();
        return json({trigger:{id:r.meta.last_row_id,min_amount_cents:minCents,kind,effect,package_id:packageId,animation_id:animationId,label,enabled}},201,headers);
      }
      const lpMatch = url.pathname.match(/^\/api\/admin\/livepix\/triggers\/(\d+)$/);
      if (lpMatch && (request.method === "PUT" || request.method === "DELETE")) {
        const denied = await requireAdmin(request,env); if (denied) return new Response(denied.body,{status:denied.status,headers:{...Object.fromEntries(denied.headers),...headers}});
        const id = Number(lpMatch[1]);
        if (request.method === "DELETE") {
          const r = await env.DB.prepare("DELETE FROM livepix_triggers WHERE id=?").bind(id).run();
          if (r.meta.changes) await env.DB.prepare("INSERT INTO admin_audit (action,package_id,created_at) VALUES (?,?,?)").bind("livepix.trigger.delete","livepix-trigger:"+id,new Date().toISOString()).run();
          return r.meta.changes ? json({deleted:true},200,headers) : json({error:"Gatilho não encontrado."},404,headers);
        }
        const b = await request.json().catch(()=>({}));
        const minCents = Math.round(Number(b.min_amount_cents));
        if (!Number.isFinite(minCents) || minCents < 0) return json({error:"Valor mínimo inválido."},400,headers);
        let kind = String(b.kind||""), effect = null, packageId = null, animationId = null;
        if (kind === "native") { if (!NATIVE_EFFECTS.has(String(b.effect))) return json({error:"Efeito nativo inválido."},400,headers); effect = String(b.effect); }
        else if (kind === "library") { if (!b.package_id || !b.animation_id) return json({error:"Escolha uma animação da biblioteca."},400,headers); packageId = String(b.package_id); animationId = String(b.animation_id); }
        else return json({error:"Tipo de gatilho inválido."},400,headers);
        const label = String(b.label||"").slice(0,80) || null;
        const enabled = b.enabled === false || b.enabled === 0 ? 0 : 1;
        const r = await env.DB.prepare("UPDATE livepix_triggers SET min_amount_cents=?,kind=?,effect=?,package_id=?,animation_id=?,label=?,enabled=? WHERE id=?").bind(minCents,kind,effect,packageId,animationId,label,enabled,id).run();
        if (r.meta.changes) await env.DB.prepare("INSERT INTO admin_audit (action,package_id,created_at) VALUES (?,?,?)").bind("livepix.trigger.update","livepix-trigger:"+id,new Date().toISOString()).run();
        return r.meta.changes ? json({updated:true},200,headers) : json({error:"Gatilho não encontrado."},404,headers);
      }
      if (url.pathname === "/api/admin/livepix/test" && request.method === "POST") {
        const denied = await requireAdmin(request,env); if (denied) return new Response(denied.body,{status:denied.status,headers:{...Object.fromEntries(denied.headers),...headers}});
        const b = await request.json().catch(()=>({}));
        const amountCents = Math.round(Number(b.amount_cents));
        if (!Number.isFinite(amountCents) || amountCents < 0) return json({error:"Valor inválido."},400,headers);
        const tier = await livepixFindTier(env, amountCents);
        if (!tier) return json({error:"Nenhum gatilho ativo para esse valor."},404,headers);
        const item = await triggerItemFromTier(env, tier);
        if (!item) return json({error:"Efeito do gatilho não existe mais."},404,headers);
        await broadcast(env,{type:"play",item});
        return json({sent:true,tier:{id:tier.id,label:tier.label,min_amount_cents:tier.min_amount_cents}},200,headers);
      }
      if (url.pathname === "/api/admin/livepix/events" && request.method === "GET") {
        const denied = await requireAdmin(request,env); if (denied) return new Response(denied.body,{status:denied.status,headers:{...Object.fromEntries(denied.headers),...headers}});
        const r = await env.DB.prepare("SELECT * FROM livepix_events ORDER BY created_at DESC LIMIT 20").all();
        return json({events:r.results||[]},200,headers);
      }
      return json({error:"Rota não encontrada."},404,headers);
    } catch (error) {
      console.error(error);
      return json({error:error?.message || "Erro interno."},500,headers);
    }
  }
};

export class OverlayHub {
  constructor(state, env) { this.state = state; this.env = env; }
  async fetch(request) {
    const url = new URL(request.url);
    if ((url.pathname === "/ws" || url.pathname === "/connect") && request.headers.get("Upgrade") === "websocket") {
      const pair = new WebSocketPair();
      this.state.acceptWebSocket(pair[1]);
      pair[1].serializeAttachment({role:"overlay"});
      return new Response(null,{status:101,webSocket:pair[0]});
    }
    if (url.pathname === "/__status") return json({sockets:this.state.getWebSockets().length},200);
    if (url.pathname === "/broadcast" && request.method === "POST") {
      const payload = await request.json(); const data = JSON.stringify(payload);
      let sent = 0;
      for (const ws of this.state.getWebSockets()) { try { ws.send(data); sent++; } catch {} }
      return json({sent},200);
    }
    return new Response("Not found",{status:404});
  }
  webSocketMessage(ws, message) { try { ws.send(JSON.stringify({type:"notice",message:"Overlay recebe apenas comandos do painel."})); } catch {} }
  webSocketClose(_ws) {}
  webSocketError(_ws) {}
}
