# Implementation Plan: Persistência SQLite de Operações

**Branch**: `004-sqlite-persistence` | **Date**: 2026-12-26 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/004-sqlite-persistence/spec.md`

## Summary

Substituir o armazenamento volátil por persistência real: `SqliteOpsStore` (`src/store/sqlite-ops-store.ts`) implementa `StorePort` sobre `node:sqlite` (`DatabaseSync`), com caminho em `OPSPILOT_DB` (default `./data/opspilot.db`) e `:memory:` para testes. DDL idempotente cria `services`, `alerts`, `incidents` e `runbooks` (incidents com `resolved_at` e `summary` anuláveis; services ganham `tier`), com `CHECK` em todo campo de domínio fechado. O seed idempotente reproduz o cenário Mercadinho (5 serviços, 6 alertas, 3 runbooks com passos estruturados). Duas tools novas (`list_incidents`, `consultar_runbook`) e revisão das descrições pelas 6 regras; `resolve_incident` passa a exigir `summary`. A composição (`serve`, seed standalone) injeta `SqliteOpsStore`; `MemoryStore` fica restrito a testes e bench.

## Technical Context

**Language/Version**: Node.js 22 LTS (>= 22.13 para `node:sqlite` sem flag), TypeScript ESM strict

**Primary Dependencies**: `node:sqlite` (`DatabaseSync`) — nativo, sem dependência nova; Zod 4; LangChain/LangGraph (tools); Express (HTTP)

**Storage**: SQLite via `node:sqlite`; arquivo em `OPSPILOT_DB` (default `./data/opspilot.db`); `:memory:` em testes

**Testing**: `node:test` via `tsx` (`npm test`), `tsc --noEmit`

**Target Platform**: Linux (dev/CLI + servidor HTTP local)

**Project Type**: web-service/CLI (Express + agente LangGraph)

**Performance Goals**: N/A — escala de plantão single-process; latência de queries triviais em SQLite local

**Constraints**: prepared statements em 100% das queries; sem ORM/driver externo; sem fallback silencioso para memória; DDL e seed idempotentes

**Scale/Scope**: 4 tabelas, ~15 linhas de seed, um store novo, 2 tools novas, revisão de descrições, migração da composição e dos testes para `:memory:`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **1. Camadas explícitas**: `SqliteOpsStore` fica na camada Model (`src/store/`, implementando `StorePort` de `src/models/store.ts`); tools falam com `OperationalService`, nunca com o store. PASS.
- **2. Validação na fronteira**: inputs das tools (status, service, summary, id) validados por schemas Zod strict; `resolveIncident` ganha `summary` obrigatório validado na borda. PASS.
- **3. Erros de domínio**: violações de `CHECK`/SQLite são mapeadas para `StoreError`/`SeedConflictError`/`*NotFoundError` existentes. PASS.
- **4. Teste é parte da tarefa**: suítes novas sobre `:memory:`; testes de tools migrados para `SqliteOpsStore(":memory:")`; `npm test`/`typecheck` verdes. PASS.
- **5. Segurança**: `OPSPILOT_DB` via env nativa do Node (sem dotenv); `data/` no `.gitignore`; nenhum segredo envolvido. PASS.
- **6. Spec antes de código**: este plano segue `/speckit.specify` + `/speckit.clarify`. PASS.
- **7. Pequeno e reversível**: tarefas em commits separados (schema/entidades → store → seed → tools → composição → testes). PASS.
- **Stack obrigatória (v2.0.0)**: SQLite via `node:sqlite` (`DatabaseSync`), prepared statements, `:memory:` em testes, `MemoryStore` só para testes/bench. PASS — alinhado por construção.

Nenhuma violação — seção Complexity Tracking não necessária.

## Project Structure

### Documentation (this feature)

```text
specs/004-sqlite-persistence/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/
│   └── tools-contract.md
└── checklists/
    └── requirements.md
```

### Source Code (repository root)

```text
src/
├── models/
│   ├── entities.ts              # + tier em Service, + summary em Incident, + Runbook
│   ├── store.ts                 # StorePort estendida (incidents por status, runbooks, summary)
│   └── memory-store.ts          # alinhado à nova porta; uso restrito a testes/bench
├── store/
│   ├── sqlite-ops-store.ts      # NOVO: DatabaseSync + DDL + prepared statements
│   └── sqlite-ops-store.test.ts # NOVO: testes ":memory:"
├── seed/
│   ├── fixtures.ts              # + runbooks, + tier nos serviços
│   └── run.ts                   # seed standalone passa a usar SqliteOpsStore
├── services/
│   └── operational-service.ts   # + listIncidents(status), + runbooks, resolve com summary
├── agents/
│   ├── tools.ts                 # + list_incidents, + consultar_runbook, descrições 6 regras
│   └── tools.test.ts            # migrado para SqliteOpsStore(":memory:")
├── http/
│   └── serve.ts                 # composição injeta SqliteOpsStore(OPSPILOT_DB)
└── config/
    └── env.ts                   # + OPSPILOT_DB com default ./data/opspilot.db
data/                            # novo, no .gitignore
```

**Structure Decision**: projeto único existente; `src/store/` é criado conforme caminho explícito da spec (`src/store/sqlite-ops-store.ts`), implementando a porta de `src/models/store.ts`. Testes permanecem colocalizados (`*.test.ts` ao lado da fonte), convenção já usada no repo.

## Phase 0 — Research

Ver [research.md](research.md). Decisões-chave:

1. **`node:sqlite` (`DatabaseSync`)** — API nativa síncrona, sem flag a partir do Node 22.13 (emite `ExperimentalWarning`, aceito e documentado). Nenhuma dependência adicionada.
2. **StorePort estendida** (não porta paralela): `listIncidents(status?)`, `resolveIncident(id, resolvedAt, summary)`, `listRunbooks(serviceId)`; `SeedFixtures` ganha `runbooks`. Mantém uma única porta para os dois stores.
3. **Runbook = passos estruturados** persistidos como coluna JSON (`steps TEXT` com `json_valid` ou tabela filha — decisão: coluna JSON por simplicidade, validada por Zod na leitura/escrita), múltiplos por serviço.
4. **`summary` obrigatório na resolução**: `resolve_incident` exige `summary`; `resolveIncident` do store recebe `resolvedAt` + `summary` e permanece idempotente.
5. **`INSERT OR IGNORE` + verificação de conteúdo** para seed idempotente, dentro de transação, replicando a semântica de `applyFixtures`.

## Phase 1 — Design

Ver [data-model.md](data-model.md), [contracts/tools-contract.md](contracts/tools-contract.md), [quickstart.md](quickstart.md).

- DDL completo das 4 tabelas com `CHECK`s e FKs.
- Contratos das tools `list_incidents`, `consultar_runbook` e mudança em `resolve_incident`.
- Fluxo de validação ponta a ponta (env, seed, restart, tools, testes).

## Constitution Check (pós-design)

Re-verificado após Phase 1: nenhuma violação introduzida; runbooks passam pela mesma porta StorePort e pelas mesmas regras de validação/erros. PASS.
