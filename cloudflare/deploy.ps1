$ErrorActionPreference = "Stop"
Write-Host "ARENA LIVE HUB - Cloudflare V2" -ForegroundColor Cyan
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Instale Node.js LTS antes de continuar: https://nodejs.org/" }
if (-not (Test-Path "node_modules")) { npm install }
Write-Host "1) Faça login no Cloudflare se ainda não fez: npx wrangler login" -ForegroundColor Yellow
Write-Host "2) Crie o D1: npx wrangler d1 create arena-live-hub-db" -ForegroundColor Yellow
Write-Host "3) Copie o database_id retornado para wrangler.jsonc." -ForegroundColor Yellow
Write-Host "4) Crie o bucket: npx wrangler r2 bucket create arena-live-hub-packages" -ForegroundColor Yellow
Write-Host "5) Crie o Pages: npx wrangler pages project create arena-live-hub --production-branch main" -ForegroundColor Yellow
Write-Host "6) Aplique a migration: npx wrangler d1 migrations apply arena-live-hub-db --remote" -ForegroundColor Yellow
Write-Host "7) Configure os secrets: npx wrangler secret put ADMIN_PASSWORD; npx wrangler secret put SESSION_SECRET; npx wrangler secret put ALLOWED_ORIGIN" -ForegroundColor Yellow
Write-Host "   ALLOWED_ORIGIN deve ser https://arena-live-hub.pages.dev (ou o domínio real criado)." -ForegroundColor Yellow
Write-Host "8) Publique API: npx wrangler deploy" -ForegroundColor Yellow
Write-Host "9) Configure API_BASE: node scripts/set-api-url.mjs https://arena-live-hub-api.SEUSUBDOMINIO.workers.dev" -ForegroundColor Yellow
Write-Host "10) Publique Pages: npx wrangler pages deploy public --project-name arena-live-hub" -ForegroundColor Yellow
Write-Host "Conclua os passos acima na ordem. O script não cria recursos sem sua confirmação." -ForegroundColor Green
