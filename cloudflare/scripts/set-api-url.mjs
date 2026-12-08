import fs from "node:fs";
const url = process.argv[2];
if (!url || !/^https:\/\//.test(url)) { console.error("Uso: node scripts/set-api-url.mjs https://NOME.SUBDOMINIO.workers.dev"); process.exit(1); }
const file = new URL("../public/config.js", import.meta.url);
fs.writeFileSync(file, `// Gerado pelo script set-api-url.mjs\nwindow.APP_CONFIG = { API_BASE: ${JSON.stringify(url.replace(/\/$/, ""))} };\n`);
console.log("API_BASE atualizado:", url);
