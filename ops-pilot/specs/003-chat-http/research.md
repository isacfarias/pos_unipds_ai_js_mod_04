# Research: Endpoint HTTP /chat (003)

## Decisões

### R1 — Express 5 já instalado; `createChatServer(deps)` retorna o app

**Decision**: `src/http/server.ts` exporta `createChatServer(deps): express.Express` (fábrica sem side effects) e `startServer(deps)` que faz `app.listen(PORT)` e semeia o store. Express 5.3.0 e `@types/express` já estão no package.json — nenhuma instalação nova para esta feature além do já presente.

**Rationale**: constituição nomeia Express como framework HTTP do projeto; fábrica separada de `listen` permite testes em porta efêmera (`server.listen(0)`).

**Alternatives**: fastify/hono (trocariam o framework prescrito); `app.listen` embutido na fábrica (impediria porta efêmera sem gambiarras).

### R2 — `strategy` validado em duas etapas (schema ≠ registry)

**Decision**: no body, `strategy` é `z.string().optional()` — o schema só valida tipo. A existência é verificada na resolução do registry: nome desconhecido lança `UnknownStrategyError` → 422.

**Rationale**: `z.enum(...)` no body misturaria 400 (sintaxe) com 422 (semântica). O spec exige códigos distintos: tipo errado → 400; nome não registrado → 422.

**Alternatives**: `z.enum` com lista do registry (impossível distinguir 400 de 422); string livre sem 422 (viola FR-005).

### R3 — Timeout de 180s por request via AbortController próprio

**Decision**: o handler cria `AbortController` por request, `setTimeout(180_000)` dispara `abort()`, o sinal vai para `strategyDeps.signal`. Quando o timer dispara, o handler responde 504 assim que o run encerrar `cancelled`. Timer é limpo no `finally` para não segurar o processo.

**Rationale**: reutiliza integralmente a semântica de cancelamento da feature 001 (strategies já respeitam `signal`); nenhum código de estratégia muda.

**Alternatives**: `Promise.race` sem abortar (vazaria chamadas ao modelo após o 504); timeout do socket Express (não propaga cancelamento ao run).

### R4 — Status ≠ `completed` responde 200 com o resultado completo

**Decision**: qualquer run que termina — `completed`, `failed`, `iteration_limit`, `step_limit`, `cancelled` — responde 200 com `{status, answer, trace, metrics, error?}`. O único 504 é o timeout do **servidor** (o resultado do run nem é entregue).

**Rationale**: falha do modelo é resultado de domínio; o caller decidiu por `strategy` e recebe o estado terminal completo. Confirma a Assumption da spec.

**Alternatives**: 500/502 para falhas (trataria resultado de domínio como erro de transporte e impediria o cliente de ler trace/métricas).

### R5 — Registry: nome → fábrica com deps por request; `reflect` decora na resolução

**Decision**: `src/agents/index.ts` exporta `createStrategyRegistry()` com entradas `react` e `plan-and-execute`. Cada entrada é `(deps: ArenaStrategyDeps) => ReasoningStrategy` — o servidor monta deps por request (makeModel real + tools do serviço compartilhado + signal). `reflect: true` envolve a fábrica com `withReflection`. O registry é injetável: `createChatServer({registry: {fake: (deps)=>fakeStrategy}})` em testes.

**Rationale**: reutiliza `createArenaStrategy`/`ArenaStrategyDeps` já existentes — o registry é basicamente o despacho da arena exposto como mapa.

**Alternatives**: registry de instâncias (estrategia precisa de deps por request — orçamento/signal/store variam); nomes `reflect:*` no mapa (redundante com a flag).

### R6 — Um MemoryStore semeado por processo; injetável em testes

**Decision**: `startServer` cria `MemoryStore`, aplica `freshFixtures()` e compartilha entre requests (OperationalService + tools serializadas já garantem consistência). `createChatServer` aceita `store` injetado para testes.

**Rationale**: confirma Assumption — um serviço real manteria estado; tools já serializam chamadas concorrentes.

**Alternatives**: store por request (determinístico, mas perde a memória operacional entre chamadas); sequelize/postgres (fora de escopo — armazenamento faseado da constituição).

### R7 — Erros de borda HTTP normalizados para o mesmo envelope

**Decision**: todos os erros respondem `{error: {code, message, issues?}}`. JSON malformado/Content-Type errado → 400 `VALIDATION_ERROR` com issue de parse; body inválido → 400 `VALIDATION_ERROR` + `issues` do zod; estratégia desconhecida → 422 `STRATEGY_NOT_FOUND`; timeout → 504 `CHAT_TIMEOUT`; demais → 500 `INTERNAL_ERROR` sanitizado.

**Rationale**: envelope único simplifica clientes; `UnknownStrategyError` ganha código público próprio em `errors.ts`.

**Alternatives**: HTML/texto padrão do Express (contrato inconsistente); códigos de domínio direto no status HTTP (mistura camadas).
