# Overlay Package v1 — Cloudflare V2

O importador recebe ZIPs contendo exatamente um `manifest.json`. O pacote deve declarar `schema_version: 1`, `package`, `runtime` e `animations`. O runtime é HTML autônomo, transparente e deve escutar `window.addEventListener("message", ...)`. Ao receber `{type: runtime.message_type, action: "play", id: trigger_id}`, executa a animação; ao receber `action: "stop"`, interrompe e limpa.

## Estrutura

```text
meu-pacote.zip
└── meu-pacote/
    ├── manifest.json
    ├── overlay.html
    ├── animacoes/efeito.html   # opcional, se o runtime usar
    └── previews/efeito.png     # opcional
```

## Exemplo de manifest.json

```json
{
  "schema_version": 1,
  "package": {"id": "meu-pacote", "name": "Meu Pacote", "version": "1.0.0"},
  "runtime": {"type": "postmessage-overlay", "entry": "overlay.html", "message_type": "meu-overlay"},
  "animations": [
    {"id": "efeito-01", "name": "Efeito 01", "category": "Futebol", "duration": 3.5, "trigger_id": "efeito-01", "source_html": "animacoes/efeito.html", "preview": "previews/efeito.png"}
  ]
}
```

## Regras

- `package.id`: minúsculas, números e hífens; 2–42 caracteres.
- `animations`: 1–250 itens. `id` e `trigger_id`: letras, números, `_` ou `-`, até 64 caracteres.
- `category`: até 40 caracteres. `duration`: 0,5–30 segundos.
- `runtime.entry`, `source_html` e `preview` precisam existir no ZIP e usar caminhos relativos seguros.
- `runtime.message_type`: 3–80 caracteres, letras, números, ponto, `_` ou `-`.
- O HTML de runtime precisa conter o listener `message` e o `message_type` declarado.
- ZIP até 15 MB; no máximo 2.500 arquivos e 80 MB descompactados (limite de aplicação).
- Não são aceitos caminhos absolutos, `..`, links simbólicos ou caminhos incompatíveis com Windows.

## Exemplo de listener no overlay.html

```html
<script>
window.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type !== "meu-overlay") return;
  if (data.action === "play" && data.id === "efeito-01") {
    // Inicie aqui a animação no Canvas.
  }
  if (data.action === "stop") {
    // Cancele requestAnimationFrame/timers e limpe o Canvas.
  }
});
</script>
```

Os pacotes são armazenados em R2; metadados em D1. O overlay público carrega runtime em iframe sandbox `allow-scripts`. Importe apenas código HTML/JS de fontes confiáveis.
