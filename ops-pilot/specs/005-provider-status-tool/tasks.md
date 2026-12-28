# Tasks: Tool de status de provedores externos

**Input**: Design documents from `/specs/005-provider-status-tool/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Incluídos — FR-009 da spec exige testes com fake fetch (sucesso, timeout, inválido) e a constituição exige teste por tarefa.

**Organization**: Tasks agrupadas por user story (US1–US3 do spec.md).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependências pendentes)
- **[Story]**: User story dona da task (US1, US2, US3)
- Caminhos relativos à raiz de `ops-pilot/`

## Phase 1: Setup

- [X] T001 Criar esqueleto `src/agents/provider-status.ts`: `type Provider = "github" | "cloudflare"`, `providerSchema`, `PROVIDER_STATUS_URLS` (data-model.md `Provider`), `ProviderFetch` e assinatura de `fetchProviderStatus` (research.md R1/R2)

## Phase 2: Foundational (bloqueia as stories)

Nada bloqueante além de T001 — a consulta é autocontida; demais phases podem seguir após o esqueleto.

## Phase 3: User Story 1 — Verificar se a falha é nossa ou do provedor (P1)

**Goal**: `fetchProviderStatus` retorna a linha compacta `<provider>: <indicator> — <description>` com fetch injetável.

**Independent Test**: fake fetch com payload canônico → invocar para `github`/`cloudflare`/default e conferir a linha — sem rede.

- [X] T002 [US1] Criar testes `src/agents/provider-status.test.ts` (red): sucesso github e cloudflare (URL correta do mapa — data-model.md `Provider`), formato `<provider>: <indicator> — <description>` (data-model.md `Saída da tool`), indicator livre repassado fielmente
- [X] T003 [US1] Implementar caminho feliz em `src/agents/provider-status.ts`: `fetchProviderStatus(provider, fetchImpl = fetch)` faz GET com `AbortSignal.timeout(5000)`, valida `providerStatusResponseSchema` (não-strict — data-model.md `ProviderStatusResponse`) e retorna a linha compacta

## Phase 4: User Story 2 — Falhas transitórias não derrubam o diagnóstico (P1)

**Goal**: timeout/rede/5xx → 1 retry; 4xx/JSON inválido → erro imediato; saída sempre string, nunca exceção (máquina de tentativa em data-model.md).

**Independent Test**: fakes que abortam, rejeitam, 503-then-OK e JSON quebrado → contagem de chamadas e strings finais.

- [X] T004 [US2] Estender `src/agents/provider-status.test.ts` (red): timeout (`TimeoutError`), erro de rede (`TypeError`) e 5xx → exatamente 2 chamadas com sucesso na 2ª; falha total → `<provider> status indisponível: <motivo>` com motivos `timeout após 5s`/`falha de rede`/`HTTP <status>`; 4xx e JSON inválido → erro imediato com 1 chamada apenas; nunca lança exceção
- [X] T005 [US2] Implementar resiliência em `src/agents/provider-status.ts`: loop máx. 2 tentativas, classificação transitório vs definitivo (research.md R3/R4), mensagens de erro sanitizadas (research.md R5)

## Phase 5: User Story 3 — Integração ao conjunto de tools (P2)

**Goal**: `check_provider_status` registrada com descrição pelas 6 regras; `createOpsTools` aceita `deps.providerFetch`.

**Independent Test**: `OPS_TOOL_SCHEMAS` com 6 nomes; tool invocada via `createOpsTools(service, { providerFetch: fake })` retorna linha/erro legível; descrição cobre "é o nosso ou do provedor?".

- [X] T006 [US3] Estender `src/agents/tools.test.ts` (red): 6 nomes em `OPS_TOOL_SCHEMAS`; schema strict rejeita provider fora do enum e chave extra; default `github`; invocação com `providerFetch` fake → linha compacta e erro legível sem exceção (contracts/tools-contract.md)
- [X] T007 [US3] Implementar em `src/agents/tools.ts`: `checkProviderStatusInputSchema` (`provider` enum + default + `.describe()` — contracts/tools-contract.md), tool `check_provider_status` com descrição pelas 6 regras e retorno string direto (sem `JSON.stringify`), registro em `OPS_TOOL_SCHEMAS`/`OPS_TOOL_NAMES`, e parâmetro opcional `deps?: { providerFetch?: ProviderFetch }` em `createOpsTools` repassado a `fetchProviderStatus`

## Phase 6: Polish & Cross-Cutting

- [X] T008 `npm run typecheck` e `npm test` verdes — incluindo regressão das 5 tools anteriores sobre `SqliteOpsStore(":memory:")`
- [X] T009 [P] Revisar descrição final de `check_provider_status` contra as 6 regras (contracts/tools-contract.md) e cenários de `quickstart.md`

## Dependencies

- T001 bloqueia tudo.
- US1 (T002–T003) e US2 (T004–T005) formam um único módulo — US2 depende da base de US1.
- US3 (T006–T007) depende de `fetchProviderStatus` completo (US1+US2).
- Phase 6 ao final.

## Parallel Execution

- T002 e T003/T005: testes podem ser escritos antes/em paralelo à implementação por pessoas diferentes (mesmo arquivo final da feature? não — teste vs src: paralelos)
- T006 pode iniciar assim que T003 existe (schema+registro não dependem da resiliência interna)

## Implementation Strategy

**MVP**: T001 + US1 — tool funcional no caminho feliz. US2 adiciona a resiliência exigida pela spec; US3 registra no conjunto. Um único commit pequeno cobre a feature toda (princípio 7), ou commits por story se preferir revisão incremental.
