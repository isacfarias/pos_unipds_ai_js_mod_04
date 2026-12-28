# Tasks: Persistência SQLite de Operações

**Input**: Design documents from `/specs/004-sqlite-persistence/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Incluídos — FR-012 da spec e princípio 4 da constituição exigem testes sobre `:memory:`.

**Organization**: Tasks agrupadas por user story (US1–US4 do spec.md) para implementação e teste independentes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependências pendentes)
- **[Story]**: User story dona da task (US1, US2, US3, US4)
- Caminhos relativos à raiz de `ops-pilot/`

## Phase 1: Setup

- [X] T001 Adicionar `data/` ao `.gitignore` (FR-011)
- [X] T002 [P] Criar helper `opsPilotDbPath()` em `src/config/env.ts` lendo `OPSPILOT_DB` com default `./data/opspilot.db` (FR-002)

## Phase 2: Foundational (bloqueia todas as stories)

Extensões de domínio e de porta que `SqliteOpsStore`, `MemoryStore`, fixtures e services dependem.

- [X] T003 Estender `src/models/entities.ts`: `tierSchema = z.enum(["critical","high","medium","low"])`, `Service.tier` (data-model.md `Service.tier`), `Incident.summary` anulável com refinamento "resolved exige summary / open exige null" (data-model.md `Incident.summary`), `runbookSchema`/`Runbook` (id, serviceId, title, steps `string[]` ordenado — data-model.md `Runbook.steps`)
- [X] T004 Estender `StorePort` e `SeedFixtures` em `src/models/store.ts`: `listIncidents(status?: IncidentStatus | "all")`, `resolveIncident(id, resolvedAt, summary)`, `listRunbooks(serviceId)`, `SeedFixtures.runbooks`
- [X] T005 Alinhar `MemoryStore` em `src/models/memory-store.ts` à nova porta: filtro de status em `listIncidents`, `summary` em `resolveIncident` (idempotente preservando registro já resolvido), `listRunbooks`, validação de `runbookSchema` em `applyFixtures`
- [X] T006 Atualizar `src/seed/fixtures.ts`: `tier` nos 5 serviços (payments `critical`, auth `high`, api-gateway `high`, orders `medium`, notifications `low`), `SEED_RUNBOOKS` com 3 runbooks de passos ordenados (`runbook-checkout`→payments, `runbook-payments`→payments, `runbook-auth`→auth), `SEED_FIXTURES`/`freshFixtures` incluindo `runbooks`
- [X] T007 Atualizar `OperationalService` em `src/services/operational-service.ts`: `listIncidents(status)`, `listRunbooks(serviceId)` (erro `ServiceNotFoundError` para serviço inexistente), `resolveIncident(id, summary)` com `summary` validado por Zod na borda (1–1000)

## Phase 3: User Story 1 — Estado do plantão persiste em disco (P1)

**Goal**: `SqliteOpsStore` implementa `StorePort` sobre `node:sqlite`; composição injeta o store real; dados sobrevivem a restart.

**Independent Test**: `OPSPILOT_DB` apontando para arquivo temporário → abrir incidente → reiniciar processo → incidente ainda listado.

- [X] T008 [US1] Criar testes `src/store/sqlite-ops-store.test.ts` (red): DDL idempotente (construir 2x no mesmo caminho e em `:memory:`), CRUD de services/alerts/incidents, `listIncidents` por status, `resolveIncident` com `summary` e idempotência, violações de `CHECK` (severity/status/tier inválidos, `resolved` sem `resolved_at`/`summary`) propagando erro de domínio — conforme data-model.md DDL e `Incident.resolvedAt`/`Incident.summary`
- [X] T009 [US1] Implementar `src/store/sqlite-ops-store.ts`: `new SqliteOpsStore(path)` com `DatabaseSync`, `mkdir -p` do diretório-pai quando path ≠ `:memory:`, `PRAGMA foreign_keys = ON`, DDL idempotente das 4 tabelas (data-model.md: services/alerts/incidents/runbooks com `CHECK`s de `Service.tier`, `Alert.severity`/`status`, `Incident.severity`/`status` e cross-field `resolved ⇔ resolved_at,summary`), todos os métodos de `StorePort` via prepared statements (`db.prepare`), erros SQLite mapeados para `StoreError`/`*NotFoundError` (research.md R5); sem SQL concatenado (FR-005)
- [X] T010 [US1] Implementar `applyFixtures` no `SqliteOpsStore` (escopo services+alerts): validação Zod do lote, checagem de conflitos por SELECT dentro de `BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK`, insert apenas dos faltantes — semântica idêntica ao `MemoryStore` (research.md R4)
- [X] T011 [US1] Trocar composição em `src/http/serve.ts` para `new SqliteOpsStore(opsPilotDbPath())` + `applyFixtures(freshFixtures())` (FR-007); remover uso de `MemoryStore` do entrypoint
- [X] T012 [US1] Verificar cenário de restart: `npm run serve` com `OPSPILOT_DB` temporário, abrir incidente via API, reiniciar, confirmar `listIncidents` persistido (quickstart.md Cenário 2)

## Phase 4: User Story 2 — Seed idempotente do cenário Mercadinho (P1)

**Goal**: seed completo (5 serviços, 6 alertas, 3 runbooks) idempotente, re-executável sem duplicar nem divergir.

**Independent Test**: aplicar seed 2x no mesmo `:memory:` → contagens inalteradas; fixture divergente com mesmo ID → `SeedConflictError` sem escrita parcial.

- [X] T013 [US2] Estender testes de `src/store/sqlite-ops-store.test.ts`: runbooks no seed (`SeedFixtures.runbooks`), idempotência completa (5 serviços/6 alertas/3 runbooks após 2 aplicações), conflito de conteúdo divergente sem escrita parcial, `listRunbooks(serviceId)` retornando passos ordenados (data-model.md `Runbook`)
- [X] T014 [US2] Implementar `listRunbooks` e ramo `runbooks` de `applyFixtures` no `SqliteOpsStore` (deserializar `steps` JSON validado por `runbookSchema`; conflito por ID divergente → `SeedConflictError`)
- [X] T015 [US2] Atualizar `src/seed/run.ts` e `src/controllers/seed-controller.ts` para usar `SqliteOpsStore` + `opsPilotDbPath()` (seed standalone passa a persistir de verdade; manter `MemoryStore` apenas se o controller exigir injeção — alinhar ao padrão do serve)
- [X] T016 [US2] Verificar `npm run seed` 2x consecutivas reportando estado idêntico (quickstart.md Cenário 1)

## Phase 5: User Story 3 — Tools de incidentes e runbook (P2)

**Goal**: `list_incidents` e `consultar_runbook` disponíveis ao agente; `resolve_incident` exige `summary`; todas as descrições seguem as 6 regras.

**Independent Test**: store `:memory:` seedado → `list_incidents` com cada `status`, `consultar_runbook` com/sem runbook, `resolve_incident` sem `summary` → erro de validação.

- [X] T017 [US3] Atualizar `src/agents/tools.test.ts` (red): `list_incidents` default `open` / `all` / `resolved`; `consultar_runbook` retorna passos ordenados, lista vazia+mensagem para serviço sem runbook, `ServiceNotFoundError` para serviço inexistente; `resolve_incident` sem `summary` falha na borda — contratos em contracts/tools-contract.md
- [X] T018 [US3] Implementar em `src/agents/tools.ts`: `listIncidentsInputSchema` (`status` enum `open|resolved|all` default `open` com `.describe()`), `consultarRunbookInputSchema` (`service` com `.describe()`), `resolveIncidentInputSchema` + `summary` obrigatório (1–1000 com `.describe()`), `IncidentDTO.summary`, `OPS_TOOL_SCHEMAS`/`OPS_TOOL_NAMES`/`createOpsTools` com as 5 tools e descrições pelas 6 regras — incluindo divisão "quando usar" entre `open_incident`, `list_incidents` e `resolve_incident` (FR-008, FR-008a, FR-009, FR-010)
- [X] T019 [US3] Verificar agente end-to-end respondendo a "quais incidentes estão abertos?" e "runbook do payments" (quickstart.md Cenário 3)

## Phase 6: User Story 4 — MemoryStore restrito a testes e bench (P3)

**Goal**: `MemoryStore` fora da composição; suítes de tools/services sobre `SqliteOpsStore(":memory:")`; bench reproduzível intacto.

**Independent Test**: `npm test` verde com suites sobre `:memory:`; `npm run bench` roda os mesmos cenários.

- [X] T020 [US4] Migrar `src/agents/tools.test.ts` e `src/services/operational-service.test.ts` para `new SqliteOpsStore(":memory:")` + `applyFixtures(freshFixtures())` (FR-012)
- [X] T021 [US4] Auditar demais usos de `MemoryStore` fora de testes/bench (`src/`, exceto `*.test.ts` e `src/bench.ts`/`src/services/arena-service.ts` default do bench) e garantir que a composição real nunca usa `:memory:` como fallback (FR-002, FR-007)
- [X] T022 [US4] Rodar `npm run bench` confirmando cenários reproduzíveis com `MemoryStore`

## Phase 7: Polish & Cross-Cutting

- [X] T023 `npm run typecheck` e `npm test` verdes (princípio 4)
- [X] T024 Revisar descrições finais das 5 tools contra checklist das 6 regras (contracts/tools-contract.md)
- [X] T025 Executar todos os cenários de `quickstart.md` ponta a ponta

## Dependencies

- Phase 2 (T003–T007) bloqueia tudo.
- US1 (T008–T012) → US2 (T013–T016): `applyFixtures` de runbooks e `listRunbooks` dependem do store criado em T009/T010.
- US2 → US3 (T017–T019): tools dependem dos métodos de service/porta estáveis e do seed com runbooks.
- US3 → US4 (T020–T022): migração dos testes depende das tools finais.
- US4 → Phase 7.

## Parallel Execution

- T001 ∥ T002 ∥ T003–T006 (arquivos distintos; T007 depende de T004)
- T008 (testes) pode ser escrita em paralelo com T009 se implementador+revisor forem separados
- T013 ∥ T015 (teste vs entrypoint de seed), T014 destrava ambos
- T020 ∥ T022 após US3

## Implementation Strategy

**MVP**: Phase 1 + 2 + US1 — persistência real funcionando (serve + restart preserva estado). US2 completa o valor do seed Mercadinho; US3 entrega as tools novas; US4 fecha a higiene dos testes. Cada task cabe em um commit (princípio 7); ordem sugerida de commits: foundational → store → seed → tools → migração de testes → polish.
