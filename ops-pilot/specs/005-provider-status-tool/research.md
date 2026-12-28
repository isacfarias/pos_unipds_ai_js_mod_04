# Research: Tool de status de provedores externos

## R1 — Onde vive a lógica de consulta

**Decision**: `src/agents/provider-status.ts` — módulo puro com `fetchProviderStatus(provider, fetchImpl?)`, chamado pela tool em `tools.ts`.

**Rationale**: `tools.ts` permanece camada de adaptação (schema strict, descrição, serialização na fila). A consulta é I/O externo sem tocar domínio/`StorePort` — passar por `OperationalService` adicionaria indireção sem valor (a camada service existe para regras de domínio sobre o store).

**Alternatives considered**: método em `OperationalService` (acoplamento ao store sem necessidade); dentro da tool (incha `tools.ts`, dificulta teste isolado).

## R2 — Injeção do fetch

**Decision**: `export type ProviderFetch = (url: string, init?: RequestInit) => Promise<Response>`; `createOpsTools(service, deps?: { providerFetch?: ProviderFetch })` com default `fetch` global. Testes instanciam `createOpsTools(service, { providerFetch: fake })`.

**Rationale**: mesma filosofia de deps injetáveis do projeto (`makeModel`, `createId`, `now`); parâmetro opcional preserva a assinatura existente (server/agents não mudam).

## R3 — Timeout e retry

**Decision**: cada tentativa usa `AbortSignal.timeout(5000)` no `init.signal`. Loop de no máximo 2 tentativas; repete somente quando a falha é transitória:

- erro de rede (`TypeError` do undici), `TimeoutError`/`AbortError` → retry
- `res.status >= 500` → retry
- `res.status` 4xx → erro imediato `HTTP <status>`
- JSON parse/Zod falhando → erro imediato `resposta inválida`
- segunda tentativa falhando (qualquer motivo) → erro final

**Rationale**: fiel à spec clarificada — transitório e definitivo separados; máx. 2 requisições por invocação.

## R4 — Classificação de erros do undici

**Decision**: identificar timeout via `error.name === "TimeoutError"` (undici/Node lança `DOMException` com esse nome para `AbortSignal.timeout`) e `error.name === "AbortError"`; `TypeError` cobre falhas de conexão/DNS. Qualquer outro `Error` → motivo genérico `falha de rede`.

## R5 — Payload e formato de saída

**Decision**: `providerStatusResponseSchema = z.object({ status: z.object({ indicator: z.string(), description: z.string() }) })` (não strict — statuspage.io pode adicionar campos; `indicator` é string livre). Sucesso: `` `${provider}: ${indicator} — ${description}` ``. Falha: `` `${provider} status indisponível: ${motivo}` `` com motivos: `timeout após 5s`, `falha de rede`, `HTTP <status>`, `resposta inválida`.

**Rationale**: schema não-strict no envelope externo (tolerância a campos extras da API), mantendo strict só na borda da tool (`provider` enum). Formato único de linha honra SC-002 e o "contexto mínimo".
