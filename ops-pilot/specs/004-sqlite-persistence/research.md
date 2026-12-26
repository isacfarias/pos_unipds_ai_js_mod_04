# Research: Persistência SQLite de Operações

## R1 — Engine SQLite

**Decision**: `node:sqlite` (`DatabaseSync`), módulo nativo do Node.js.

**Rationale**: Mandato da spec e da constituição v2.0.0 (sem ORM/driver externo). A API é síncrona — adequada para o volume trivial de dados e para a serialização já existente das tools (fila de concorrência 1). Desde Node 22.13 `DatabaseSync` não exige `--experimental-sqlite`; emite `ExperimentalWarning`, aceito e documentado no quickstart. `@types/node` 22.x já traz `node:sqlite`.

**Alternatives considered**: `better-sqlite3` (dependência nativa externa — rejeitado pela constituição); Sequelize/PostgreSQL (removido da stack na v2.0.0); `sql.js`/WASM (overhead sem benefício).

## R2 — Extensão da porta de store

**Decision**: Estender `StorePort` em `src/models/store.ts` em vez de criar interface paralela `OpsStore`.

**Rationale**: Uma única porta mantém `MemoryStore` e `SqliteOpsStore` substituíveis (testes/bench trocam implementação sem tocar services). Mudanças:
- `listIncidents(status?: IncidentStatus | "all")` — filtro no store (SQL `WHERE`), default `open` fica na tool.
- `resolveIncident(id, resolvedAt, summary)` — assinatura ganha `summary` obrigatório.
- `listRunbooks(serviceId): Promise<Runbook[]>` — novo método.
- `SeedFixtures` ganha `runbooks: readonly Runbook[]`.
- `Service` ganha `tier`; `Incident` ganha `summary: string | null`.

**Alternatives considered**: interface `OpsStore` separada (a spec diz "OpsStore (ou equivalente)" — a porta existente *é* o equivalente; duplicar quebraria a substituibilidade).

## R3 — Modelo de Runbook

**Decision**: `runbooks(id TEXT PK, service_id TEXT FK, title TEXT, steps TEXT NOT NULL CHECK json_valid(steps))` — passos como array JSON ordenado, validado por Zod (`runbookSchema`) na borda do store.

**Rationale**: Passos estruturados (decisão de clarificação) cabem em JSON ordenado; coluna única evita tabela filha e JOIN para o caso de uso de leitura integral. `CHECK json_valid(steps)` garante integridade no banco; Zod garante shape (`{ position, instruction }[]` ou `string[]` — decidido: `string[]` ordenado, mais simples e suficiente).

**Alternatives considered**: tabela filha `runbook_steps` (normalização sem necessidade — nunca se consulta passo individual); markdown livre (rejeitado na clarificação).

## R4 — Seed idempotente em SQL

**Decision**: `applyFixtures` no `SqliteOpsStore` valida o lote com Zod, checa conflitos via `SELECT` por ID dentro de `BEGIN IMMEDIATE`, e insere faltantes — mesma semântica do `MemoryStore` (ID igual + conteúdo idêntico → ignora; ID igual + divergente → `SeedConflictError`; nunca sobrescreve/remove).

**Rationale**: Reusa o contrato já testado; transação garante "sem escrita parcial". Comparação de conteúdo campo a campo (não JSON.stringify) por clareza.

**Alternatives considered**: `INSERT OR IGNORE` puro (não detecta divergência de conteúdo — rejeitado); `UPSERT` (violaria "nunca sobrescreve").

## R5 — Erros do SQLite → domínio

**Decision**: `try/catch` em volta de operações que podem violar `CHECK`/FK/`UNIQUE`, mapeando `Error` do `node:sqlite` (`errcode`/`message` com `CHECK constraint failed`) para `StoreError`/`*NotFoundError`/`ValidationError` conforme o caso.

**Rationale**: Princípio 3 — falhas previsíveis usam classes de erro próprias; nunca vazar erro de driver.

## R6 — `summary` e `resolveIncident`

**Decision**: `resolve_incident` tool exige `summary` (clarificação Q3); `OperationalService.resolveIncident(id, summary)` valida Zod; store persiste `summary` + `resolved_at` na mesma `UPDATE`. Idempotência: já `resolved` retorna o registro existente sem exigir/alterar `summary`.

**Rationale**: Borda valida; domínio exige; store mantém idempotência atual.

## R7 — Composição e `data/`

**Decision**: `src/http/serve.ts` e `src/seed/run.ts` instanciam `new SqliteOpsStore(process.env.OPSPILOT_DB ?? "./data/opspilot.db")` via helper em `src/config/env.ts` (`opsPilotDbPath()`); o construtor faz `mkdir -p` do diretório-pai quando o caminho não é `:memory:`. `data/` adicionado ao `.gitignore`. Bench e testes continuam com `MemoryStore`/`SqliteOpsStore(":memory:")` conforme o caso.

**Alternatives considered**: ler `process.env` direto no store (acoplamento — rejeitado; path entra pelo construtor).
