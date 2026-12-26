# Data Model: Endpoint HTTP /chat (003)

Somente contratos de transporte — nenhuma entidade de domínio nova (o run é o `ReasoningResult` da feature 001; reflexão da 002).

## Entidades de transporte

### ChatRequest (body de POST /chat)

| Campo | Tipo | Regras |
|---|---|---|
| `message` | `string` | Obrigatória. Mesma regra de `strategyInputSchema`: trim, 1–10.000 chars. |
| `strategy` | `string` | Opcional, default `"react"`. Tipo apenas — existência é validada no registry (422), não no schema (400). |
| `reflect` | `boolean` | Opcional, default `false`. `true` envolve a estratégia com `withReflection`. |

Campos extras no body → 400 (`z.strictObject`).

### ChatResponse (200)

| Campo | Tipo | Regras |
|---|---|---|
| `status` | `RunStatus` | Estado terminal do run (`completed`, `failed`, `iteration_limit`, `step_limit`, `cancelled`). |
| `answer` | `string` | Resposta pública final. |
| `trace` | `TraceEvent[]` | Eventos públicos sequenciados (inclui `critique` quando `reflect`). |
| `metrics` | `{llmCalls: number, latencyMs: number}` | Agregado do run (base + críticos + regenerações). |
| `error` | `{code, message}?` | Presente quando `status !== "completed"`; códigos públicos da feature 001. |

### ChatError (4xx/5xx)

| Campo | Tipo | Regras |
|---|---|---|
| `error.code` | `string` | Código público: `VALIDATION_ERROR`, `STRATEGY_NOT_FOUND`, `CHAT_TIMEOUT`, `INTERNAL_ERROR`. |
| `error.message` | `string` | Mensagem pública sanitizada — nunca stack, payload de SDK ou segredo. |
| `error.issues` | `{path: string, message: string}[]?` | Somente em 400: uma entrada por violação do zod (campo + motivo). |

## Mapeamento HTTP

| Situação | Status | Corpo |
|---|---|---|
| Run terminado (qualquer status) | 200 | `ChatResponse` |
| Body com tipo errado / campo extra / message inválida | 400 | `ChatError` + `issues` |
| JSON malformado ou Content-Type não-JSON | 400 | `ChatError` + `issues` (parse) |
| `strategy` não registrado | 422 | `ChatError` `STRATEGY_NOT_FOUND` |
| Execução > 180s | 504 | `ChatError` `CHAT_TIMEOUT` (run abortado via signal) |
| Erro inesperado | 500 | `ChatError` `INTERNAL_ERROR` |

## Registry (src/agents/index.ts)

| Entrada | Resolução |
|---|---|
| `react` | `createReactStrategy(deps)` |
| `plan-and-execute` | `createPlanAndExecuteStrategy(deps)` |
| `reflect: true` + nome | `withReflection(base, deps)` — flag do body, não nome do mapa |

Deps por request: `makeModel` (fábrica real com env), `tools` sobre o serviço compartilhado, `maxIterations` default do contrato, `signal` do AbortController de 180s. Testes injetam um registry próprio (fakes) e um `store` — nada lê `.env` no caminho injetado.

## Constantes

| Nome | Valor | Fonte |
|---|---|---|
| `CHAT_TIMEOUT_MS` | `180_000` | spec FR-007 |
| `PORT` default | `3000` | Assumption |
