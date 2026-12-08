# Arena LIVE Hub — Cloudflare V2

V2 cloud-native do painel TikTok LIVE. A interface pública fica em Cloudflare Pages (`*.pages.dev`); a API fica em Cloudflare Workers (`*.workers.dev`); D1 guarda catálogo e auditoria; R2 guarda os arquivos dos pacotes; Durable Objects mantêm o WebSocket para disparos em tempo real.

## Arquitetura

- **Pages:** `index.html` (painel de controle autenticado), `admin.html` (Admin Master), `overlay.html` (overlay público transparente).
- **Worker API:** login, sessão assinada, catálogo, importação/exclusão de pacotes, comandos e mídia.
- **D1:** metadados dos pacotes/animações, tentativas de login e auditoria.
- **R2:** runtimes HTML, previews e recursos de cada pacote.
- **Durable Object:** WebSocket broadcast para o overlay aberto no TikTok LIVE Studio.

A senha do Admin Master e a chave de assinatura são Secrets do Worker; nunca ficam no JavaScript público. O overlay é público, mas os endpoints de importação, remoção e disparo exigem token autenticado.

## Requisitos

- Conta Cloudflare com Workers, Pages, D1, R2 e Durable Objects habilitados.
- Node.js LTS e npm.
- Wrangler CLI (instalado pelo `npm install`).

## Publicação inicial (Windows PowerShell)

Abra PowerShell na pasta `cloudflare` deste pacote.

1. Instale as dependências:

```powershell
npm install
npx wrangler login
```

2. Crie o banco D1 e o bucket R2:

```powershell
npx wrangler d1 create arena-live-hub-db
npx wrangler r2 bucket create arena-live-hub-packages
```

3. Copie o `database_id` que o comando D1 retornar e substitua `COLE_AQUI_O_DATABASE_ID_DO_D1` em `wrangler.jsonc`. Não altere os bindings `DB`, `PACKAGES` e `HUB`.

4. Crie o projeto Pages:

```powershell
npx wrangler pages project create arena-live-hub --production-branch main
```

Se o nome estiver ocupado, escolha outro nome e use o mesmo em todos os comandos Pages. Anote a URL real `https://NOME.pages.dev`.

5. Aplique as tabelas no banco remoto:

```powershell
npx wrangler d1 migrations apply arena-live-hub-db --remote
```

6. Configure os secrets (use senhas longas e exclusivas):

```powershell
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
npx wrangler secret put ALLOWED_ORIGIN
```

- `ADMIN_PASSWORD`: senha do Admin Master.
- `SESSION_SECRET`: segredo aleatório com pelo menos 32 caracteres. Gere um valor no PowerShell com `[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))`, copie o resultado e cole quando `wrangler secret put SESSION_SECRET` solicitar.
- `ALLOWED_ORIGIN`: origem exata do Pages, por exemplo `https://arena-live-hub.pages.dev` (sem barra no final).

7. Publique o Worker API:

```powershell
npx wrangler deploy
```

Anote a URL `workers.dev` exibida. Ela terá formato semelhante a `https://arena-live-hub-api.SUBDOMINIO.workers.dev`.

8. Configure a URL da API no frontend e publique Pages:

```powershell
node scripts/set-api-url.mjs https://arena-live-hub-api.SUBDOMINIO.workers.dev
npx wrangler pages deploy public --project-name arena-live-hub
```

Substitua a URL de exemplo pela URL exata exibida ao publicar o Worker. Se o nome Pages escolhido foi diferente, altere `--project-name`.

## Endereços após publicar

- Painel: `https://SEU-PROJETO.pages.dev/`
- Admin Master: `https://SEU-PROJETO.pages.dev/admin.html`
- Overlay público: `https://SEU-PROJETO.pages.dev/overlay.html`
- API health: `https://SEU-WORKER.workers.dev/api/health`

No TikTok LIVE Studio, adicione uma fonte Link e use a URL HTTPS do overlay. O overlay não exige login; o painel e o Admin Master exigem a senha master para disparar efeitos e gerenciar pacotes.

## Instalar o Arena LIVE Demo

1. Abra `/admin.html`.
2. Entre com `ADMIN_PASSWORD`.
3. Clique em **IMPORTAR ARENA LIVE DEMO**.
4. O navegador envia o ZIP de demonstração incluso em `public/demo/arena-live-demo.zip` para a API.
5. O Worker valida o manifesto, grava os arquivos no R2 e metadados no D1.
6. Abra o painel `/` e teste os 16 efeitos.

O demo mantém 8 efeitos de Futebol e 8 de Presentes. O overlay usa o runtime original Arena com `postMessage` em iframe sandbox.

## Uso durante a LIVE

1. Abra `/admin.html` no computador e autentique.
2. Abra `/` no computador ou celular e autentique com a mesma senha.
3. No TikTok LIVE Studio, adicione `/overlay.html` como fonte Link.
4. Deixe a página do overlay aberta.
5. No painel, selecione a categoria e clique no efeito. O Worker valida a sessão e envia o evento pelo Durable Object WebSocket aos overlays conectados.

O painel precisa estar autenticado em cada dispositivo. Favoritos são guardados localmente no navegador via `localStorage`.

## Importar outros pacotes

Use o Admin Master → Importar novo pacote ZIP. O formato é documentado em `public/docs/PACOTES-IMPORTACAO.md`; schema em `public/docs/overlay-package.schema.json`. O pacote precisa conter exatamente um `manifest.json` v1 e runtime HTML com listener `message`. Limites de aplicação: ZIP até 15 MB, até 2.500 arquivos, 80 MB descompactados e 250 animações. Importe somente arquivos de origem confiável. A V2 cloud não importa os uploads avulsos de V1 nesta primeira versão; o fluxo de distribuição é por pacote ZIP.

## Desenvolvimento local

```powershell
npm install
npx wrangler dev
```

Para pré-visualizar somente os arquivos Pages:

```powershell
npx wrangler pages dev public
```

Para ambiente local completo, configure D1/R2 locais e os valores de desenvolvimento em `.dev.vars` (não versionar esse arquivo). Consulte `wrangler dev --help` para escolher os bindings locais/remotos.

## Segurança e limites

- Nunca publique `ADMIN_PASSWORD` ou `SESSION_SECRET` em `config.js`, HTML, Git ou prints.
- O Admin Master usa token HMAC com validade de 8 horas, guardado no `localStorage` do navegador. Faça logout em computadores compartilhados.
- Login tem limite de tentativas por IP com janela de 15 minutos, usando hash do IP no D1.
- API valida `Origin` contra `ALLOWED_ORIGIN`; se mudar o domínio Pages, atualize esse secret e publique de novo se necessário.
- Overlay público só recebe eventos; não possui endpoint de disparo.
- HTML de pacote roda em iframe `sandbox="allow-scripts"` e recebe CSP restritiva. Ainda assim, importe apenas pacotes confiáveis.
- Não habilite CORS `*` para a API administrativa.
- O Worker aceita ZIPs de até 15 MB. Não aumente limites sem rever memória e tempo de execução do Worker.
- R2 não fica público diretamente: arquivos são entregues pelo endpoint `/media/` do Worker.

## D1 e R2: por que são usados

- **D1** é necessário para o catálogo central compartilhado e metadados persistentes de pacotes/animações, auditoria e proteção de tentativas de login.
- **R2** é necessário para guardar os arquivos de animação e previews sem empacotar todo o conteúdo no Worker.
- **Durable Objects** são usados para WebSocket em tempo real; não usamos Socket.IO no ambiente Cloudflare.
- **Workers** executam API e autenticação. **Pages** hospeda a interface pública `pages.dev`.

## Solução de problemas

- **API 403 Origin:** `ALLOWED_ORIGIN` precisa ser exatamente a origem Pages, sem barra final.
- **API 500 D1:** confira `database_id`, binding `DB` e se aplicou migrations com `--remote`.
- **Erro R2:** confira se o bucket `arena-live-hub-packages` existe e o binding `PACKAGES` está igual ao `wrangler.jsonc`.
- **Erro Durable Object:** confira binding `HUB`, classe `OverlayHub` e migration `v1`; publique novamente o Worker.
- **Tela de configuração:** `public/config.js` ainda contém `YOUR_ACCOUNT_SUBDOMAIN`; rode `set-api-url.mjs` com a URL real.
- **Overlay desconectado:** confira `/api/health`, a URL do Worker em `config.js`, se o overlay está aberto e se `ALLOWED_ORIGIN` contém o domínio Pages correto.
- **TikTok não carrega:** teste primeiro a URL pública `/overlay.html` no Chrome; depois cole a mesma URL HTTPS no TikTok LIVE Studio.

## Conteúdo do pacote

- `src/index.js`: Worker API + Durable Object WebSocket.
- `migrations/0001_init.sql`: esquema D1.
- `public/`: frontend Pages, overlay e pacote demo.
- `wrangler.jsonc`: bindings e configuração Worker.
- `scripts/set-api-url.mjs`: grava a URL Worker em `config.js`.
- `deploy.ps1`: roteiro assistido de implantação.
- `../legacy/`: ZIP V1 local preservado.
