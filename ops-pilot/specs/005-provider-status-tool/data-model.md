# Data Model: Tool de status de provedores externos

Feature sem persistência — apenas o payload externo e o contrato da tool.

## Provider (enum fechado)

| Valor | URL da status page (statuspage.io /api/v2/status.json) |
|---|---|
| `github` (default) | `https://www.githubstatus.com/api/v2/status.json` |
| `cloudflare` | `https://www.cloudflarestatus.com/api/v2/status.json` |

Mapa constante `PROVIDER_STATUS_URLS: Record<Provider, string>` em `src/agents/provider-status.ts`.

## ProviderStatusResponse (payload externo — Zod, não-strict)

```ts
{
  status: {
    indicator: string;    // ex.: "none" | "minor" | "major" | "critical" (livre)
    description: string;  // ex.: "All Systems Operational"
  }
}
```

Campos extras do statuspage.io são ignorados (objeto não-strict, tolerância ao envelope).

## Saída da tool (string única — nunca exceção)

| Caso | Formato |
|---|---|
| Sucesso | `<provider>: <indicator> — <description>` — ex.: `github: none — All Systems Operational` |
| Falha final | `<provider> status indisponível: <motivo>` — motivos: `timeout após 5s`, `falha de rede`, `HTTP <status>`, `resposta inválida` |

## Resiliência (máquina de tentativa)

```text
tentativa 1 ──ok──→ valida zod ──ok──→ sucesso
      │                  └─ inválido ─→ erro imediato (sem retry)
      ├─ rede/timeout/5xx ─→ tentativa 2 (mesmas regras)
      ├─ 4xx ─→ erro imediato (sem retry)
      └─ tentativa 2 falha ─→ erro final
```

Máximo 2 requisições por invocação; `AbortSignal.timeout(5000)` por tentativa.
