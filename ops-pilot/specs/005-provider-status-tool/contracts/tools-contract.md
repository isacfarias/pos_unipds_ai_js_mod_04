# Contracts: `check_provider_status`

Tool `DynamicStructuredTool` — serializada na fila existente (concorrência 1), input Zod strict, retorno **string** (não JSON.stringify de objeto — a linha já é o resultado).

## Schema de input

```ts
checkProviderStatusInputSchema = z.strictObject({
  provider: z.enum(["github", "cloudflare"]).default("github")
    .describe("Provedor a consultar na status page pública: 'github' (padrão) ou 'cloudflare'."),
});
```

## Descrição (6 regras)

- **Nome claro**: `check_provider_status`.
- **Quando usar**: "Consulta a status page pública de um provedor externo (GitHub ou Cloudflare). Use quando houver suspeita de problema externo — para responder 'é o nosso serviço ou o do provedor?' ou verificar se uma dependência está fora do ar. Não consulta alertas internos (use list_alerts) nem incidentes (use list_incidents)."
- **Campo**: `provider` com `.describe()` (enum explícito + default `github`).
- **Retorno declarado**: "Retorna uma linha `provider: indicator — description` (ex.: `github: none — All Systems Operational`); em caso de falha de consulta, retorna mensagem legível `provider status indisponível: motivo` — nunca lança exceção."

## Comportamento

| Situação | Resultado |
|---|---|
| 200 + payload válido | `github: none — All Systems Operational` |
| rede/timeout/5xx na 1ª tentativa | 1 retry automático |
| 4xx ou JSON inválido | erro legível imediato |
| falha após retry | `github status indisponível: <motivo>` |

## Registro

`OPS_TOOL_SCHEMAS`/`OPS_TOOL_NAMES`/`createOpsTools` passam a 6 tools. Injeção: `createOpsTools(service, deps?)` onde `deps.providerFetch` substitui o `fetch` global em testes.
