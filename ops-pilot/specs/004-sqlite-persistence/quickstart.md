# Quickstart: Persistência SQLite de Operações

## Pré-requisitos

- Node.js >= 22.13 (`node:sqlite`/`DatabaseSync` sem flag; um `ExperimentalWarning` na saída é esperado).
- `npm install` já executado (nenhuma dependência nova é adicionada).

## Setup

```bash
# caminho do banco (opcional; default ./data/opspilot.db)
export OPSPILOT_DB=./data/opspilot.db
```

`data/` está no `.gitignore`. O diretório é criado automaticamente na primeira execução.

## Cenário 1 — Seed e schema

```bash
npm run seed          # aplica fixtures no banco de OPSPILOT_DB
npm run seed          # segunda vez: idempotente, sem duplicatas
```

Esperado: arquivo `data/opspilot.db` criado; 5 serviços, 6 alertas, 3 runbooks; segunda execução reporta estado inalterado.

## Cenário 2 — Persistência entre restarts

```bash
npm run serve   # sobe API com SqliteOpsStore
# POST /chat ou CLI: abrir um incidente via open_incident
# encerrar o processo e subir novamente
```

Esperado: `list_incidents` (default `open`) continua retornando o incidente criado antes do restart.

## Cenário 3 — Tools do agente

- `list_incidents` sem parâmetro → apenas `open`; com `{"status":"all"}` → open + resolved.
- `resolve_incident` com `{"id": "<uuid>", "summary": "reiniciado o pool de conexões"}` → incidente `resolved` com `resolvedAt` e `summary` preenchidos; sem `summary` → erro de validação.
- `consultar_runbook` com `{"service":"payments"}` → runbooks do fluxo de checkout e de payments com passos ordenados; serviço sem runbook → lista vazia + mensagem clara.

## Cenário 4 — Verificação automatizada

```bash
npm run typecheck && npm test
```

Esperado: verde. Suites novas de `sqlite-ops-store` cobrem sobre `:memory:`: DDL idempotente, seed (idempotência e conflito), abrir/listar/resolver com `summary`, filtros de status e violações de `CHECK`. Suites de `tools`/`operational-service` rodam sobre `SqliteOpsStore(":memory:")`.

## Bench

```bash
npm run bench   # continua usando MemoryStore — cenários reproduzíveis
```
