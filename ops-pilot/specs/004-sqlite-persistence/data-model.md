# Data Model: Persistência SQLite de Operações

## Entidades (domínio — `src/models/entities.ts`)

### Service (estendido)

| Campo | Tipo | Regras |
|---|---|---|
| id | string | slug `^[a-z0-9][a-z0-9-]{0,63}$` (PK) |
| name | string | trim 1–120, único |
| tier | enum | `critical` \| `high` \| `medium` \| `low` — **novo** |

### Alert (inalterado)

| Campo | Tipo | Regras |
|---|---|---|
| id | string | 1–128 (PK) |
| serviceId | string | FK → services.id |
| description | string | trim 1–1000 |
| severity | enum | `low` \| `medium` \| `high` \| `critical` |
| status | enum | `firing` \| `resolved` |
| createdAt | string | ISO 8601 UTC `Z` |

### Incident (estendido)

| Campo | Tipo | Regras |
|---|---|---|
| id | string | UUID (PK) |
| title | string | trim 1–200 |
| serviceId | string | FK → services.id |
| severity | enum | `low` \| `medium` \| `high` \| `critical` |
| status | enum | `open` \| `resolved` |
| createdAt | string | ISO 8601 UTC `Z` |
| resolvedAt | string \| null | ISO UTC; `resolved` exige valor, `open` exige `null` |
| summary | string \| null | **novo**; obrigatório quando `resolved`, `null` quando `open` |

### Runbook (novo)

| Campo | Tipo | Regras |
|---|---|---|
| id | string | slug estável (PK) |
| serviceId | string | FK → services.id |
| title | string | trim 1–200 |
| steps | string[] | lista ordenada de passos, cada um trim 1–500, min 1 item |

Transição de estado de Incident: `open → resolved` (única; resolve é idempotente). Demais entidades são append-only via seed.

## DDL (SQLite — executada idempotentemente no construtor, `CREATE TABLE IF NOT EXISTS`)

```sql
CREATE TABLE IF NOT EXISTS services (
  id    TEXT PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE,
  tier  TEXT NOT NULL CHECK (tier IN ('critical','high','medium','low'))
);

CREATE TABLE IF NOT EXISTS alerts (
  id          TEXT PRIMARY KEY,
  service_id  TEXT NOT NULL REFERENCES services(id),
  description TEXT NOT NULL,
  severity    TEXT NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  status      TEXT NOT NULL CHECK (status IN ('firing','resolved')),
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS incidents (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  service_id  TEXT NOT NULL REFERENCES services(id),
  severity    TEXT NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  status      TEXT NOT NULL CHECK (status IN ('open','resolved')),
  created_at  TEXT NOT NULL,
  resolved_at TEXT,
  summary     TEXT,
  CHECK ((status = 'resolved') = (resolved_at IS NOT NULL)),
  CHECK ((status = 'resolved') = (summary IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS runbooks (
  id         TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES services(id),
  title      TEXT NOT NULL,
  steps      TEXT NOT NULL CHECK (json_valid(steps))  -- array JSON ordenado de strings
);
```

`PRAGMA foreign_keys = ON` na abertura da conexão.

## Seed — cenário Mercadinho (idempotente)

- **services (5)**: api-gateway, auth, payments, orders, notifications — cada um com `tier` (ex.: payments `critical`, auth `high`, api-gateway `high`, orders `medium`, notifications `low`; valores finais fixados nas fixtures).
- **alerts (6)**: alert-001…006 já existentes (3 firing, 3 resolved).
- **runbooks (3)**: `runbook-checkout` → `payments` (fluxo de checkout), `runbook-payments` → `payments`, `runbook-auth` → `auth`; cada um com passos ordenados.
- **incidents**: seed vazio — criados via `open_incident`.

Semântica de `applyFixtures` preservada: lote validado por Zod; IDs existentes com conteúdo idêntico ignorados; mesmo ID divergente → `SeedConflictError` sem escrita parcial (transação `BEGIN IMMEDIATE` … `COMMIT`/`ROLLBACK`); nunca remove nem sobrescreve.

## StorePort (contrato estendido — `src/models/store.ts`)

```ts
interface StorePort {
  listServices(): Promise<Service[]>;
  listAlerts(status?: AlertStatus): Promise<Alert[]>;
  listIncidents(status?: IncidentStatus | "all"): Promise<Incident[]>;
  getService(id: string): Promise<Service | undefined>;
  getIncident(id: string): Promise<Incident | undefined>;
  createIncident(incident: Incident): Promise<Incident>;
  resolveIncident(id: string, resolvedAt: string, summary: string): Promise<Incident>;
  listRunbooks(serviceId: string): Promise<Runbook[]>;
  applyFixtures(fixtures: SeedFixtures): Promise<void>; // SeedFixtures + runbooks
}
```

`MemoryStore` é atualizado para a nova porta (mesma semântica, em Maps) e permanece para testes/bench.
