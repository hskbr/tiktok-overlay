# TikTok LIVE Overlay — Cloudflare V2

Este pacote inclui a nova edição Cloudflare (Pages + Workers + D1 + R2 + Durable Objects) e preserva o ZIP da edição local V1 em `legacy/`.

**Comece por:** `cloudflare/README.md`. A publicação exige uma conta Cloudflare, Node.js e a criação dos recursos no painel/CLI. Nenhum recurso foi criado na sua conta por este pacote; as instruções e os arquivos de implantação estão prontos, mas você ainda precisa executar o deploy autenticado.

A URL final do overlay será `https://SEU-PROJETO.pages.dev/overlay.html`, após publicar Pages e configurar `cloudflare/public/config.js` com a URL real do Worker.
