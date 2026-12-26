# Tasks: Endpoint HTTP /chat

**Input**: Design em `specs/003-chat-http/`.
**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contrato](contracts/chat-api.md), [quickstart.md](quickstart.md), `.specify/memory/constitution.md` e as features 001/002 implementadas.
**Tests**: Obrigatórios pela spec/constituição — testes de integração primeiro, observando falha antes de implementar; cada fatia termina com testes/typecheck verdes.
**Organization**: Histórias em ordem P1 → P2 → P3. Não há setup (Express já instalado); a fundação é o erro de domínio novo + schema do body. Somente tarefas documentadas nesta etapa, nenhuma implementada.

## Format: `[ID] [P?] [Story] Description`

- `[P]` indica arquivos distintos trabalháveis em paralelo após pré-requisitos; não autoriza subagentes nem concorrência no mesmo arquivo.
- `[US1]`–`[US3]` correspondem às histórias da spec.
- Caminhos relativos à raiz de ops-pilot. Checkbox só marcado após execução e validação real.

## Path Conventions

Novos arquivos em `src/http/` (server.ts, server.test.ts, serve.ts) e `src/agents/index.ts`; extensão pontual em `src/domain/errors.ts` e `package.json`.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Sem setup — Express 5.3.0 + `@types/express` já instalados; baseline deve estar verde.

- [x] T001 Confirmar baseline (`npm test`, `npx tsc --noEmit`) e revisar `src/agents/react.ts`, `src/agents/reflection.ts`, `src/controllers/arena-controller.ts` (`createArenaStrategy`/`ArenaStrategyDeps`), `src/agents/model.ts` e `src/domain/errors.ts` como pontos de extensão; nenhuma instalação.

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Erro de domínio para 422 e schema do body — bloqueiam handler e registry.

- [x] T002 Adicionar `UnknownStrategyError` (código público `STRATEGY_NOT_FOUND`, mensagem com o nome rejeitado) em `src/domain/errors.ts`, citando `data-model.md` seção ChatError como fonte do código.
- [x] T003 Definir `chatRequestSchema` (em `src/http/server.ts` quando criado — ou `src/agents/index.ts` se preferir coesão com o registry): `z.strictObject` com `message` reusando `strategyInputSchema`, `strategy: z.string().optional().default("react")`, `reflect: z.boolean().optional().default(false)` — citando `data-model.md` seção ChatRequest (`ChatRequest.message`, `ChatRequest.strategy`, `ChatRequest.reflect`). Tipo apenas para `strategy`: existência é 422, não 400 (research R2).

**Checkpoint**: Erro e schema disponíveis; suíte existente verde.

## Phase 3: User Story 1 — Perguntar ao copiloto via HTTP (Priority: P1) — MVP

**Goal**: `POST /chat` executa a estratégia resolvida e devolve 200 `{status, answer, trace, metrics, error?}`; `reflect: true` aplica `withReflection`.

**Independent Test**: `POST /chat` via fetch contra `listen(0)` com registry fake — 200 com os três campos, sem rede. Cenários 1–3 da spec.

### Tests for User Story 1 ⚠️

- [x] T004 [US1] Escrever `src/http/server.test.ts`: subir `createChatServer` com `registry` fake (`{fake: (deps) => stubReasoningStrategy}`) e `store` injetado em `listen(0)`; casos: `{"message":"x"}` → 200 com `answer`/`trace`/`metrics` da fake; `strategy:"fake"` → idem; `reflect:true` → o resultado vem da estratégia decorada (verificar via flag observável na fake ou `critique` no trace); default `react` documentado — conforme `contracts/chat-api.md` seções 1–3.

### Implementation for User Story 1

- [x] T005 [US1] Implementar `createChatServer(deps)` em `src/http/server.ts`: `express.json()` com error handler de parse → 400; `POST /chat` ordenando parse do body (400) → resolução no registry (422) → run com `AbortController` de 180s (504) → resposta 200 com `ChatResponse` completo — conforme `contracts/chat-api.md` seções 1–2 e `data-model.md` (ChatResponse). Envelope de erro único `{error:{code,message,issues?}}` com `issues` do zod em 400 (ChatError.issues).
- [x] T006 [US1] Implementar `createStrategyRegistry` em `src/agents/index.ts`: mapa `react`→`createReactStrategy`, `plan-and-execute`→`createPlanAndExecuteStrategy` sobre `ArenaStrategyDeps`; `reflect: true` envolve a fábrica com `withReflection`; nome ausente lança `UnknownStrategyError` — conforme `data-model.md` seção Registry e research R5.
- [x] T007 [US1] Implementar `src/http/serve.ts` entrypoint: cria `MemoryStore`, aplica `freshFixtures()` + serviço compartilhado, `createChatServer` com registry default e `listen(PORT||3000)`; log de startup com aviso de volatilidade — conforme `data-model.md` constantes e spec FR-009. Script `"serve"` em `package.json`.

**Checkpoint**: US1 completa — endpoint executa estratégias reais e fake via HTTP.

## Phase 4: User Story 2 — Erros de borda previsíveis e tipados (Priority: P2)

**Goal**: 400 com issues do zod, 422 com nome rejeitado, 504 por timeout com cancelamento propagado.

**Independent Test**: bodies inválidos → 400 com issues; `strategy:"bogus"` → 422; fake que nunca resolve + timeout reduzido → 504 e `AbortSignal` observado. Cenários 1–3 da spec.

### Tests for User Story 2 ⚠️

- [x] T008 [P] [US2] Ampliar `src/http/server.test.ts`: bodies `{"message":42}`, `{}`, `{"message":"","extra":1}` e JSON malformado/Content-Type errado → 400 `VALIDATION_ERROR` com `issues[]` (campo+motivo); estratégia não instanciada — conforme `contracts/chat-api.md` tabela de erros e edge cases.
- [x] T009 [P] [US2] Ampliar `src/http/server.test.ts`: `{"strategy":"bogus"}` → 422 `STRATEGY_NOT_FOUND` com o nome no message, sem instanciar; `{"strategy":"bogus","reflect":true}` → 422 (nome precede decoração) — conforme research R2 e edge cases da spec.
- [x] T010 [P] [US2] Ampliar `src/http/server.test.ts`: fake que nunca resolve + `chatTimeoutMs` injetado curto (ex.: 50ms) → 504 `CHAT_TIMEOUT`; verificar que o `signal` do AbortController chegou à fake e o run foi interrompido — conforme `contracts/chat-api.md` seção 2 e research R3.

### Implementation for User Story 2

- [x] T011 [US2] Completar `src/http/server.ts`: mapear `z.ZodError` → 400 com `issues`, erro de parse JSON → 400, `UnknownStrategyError` → 422, timeout do servidor → 504 (`chatTimeoutMs` injetável, default `CHAT_TIMEOUT_MS` de `data-model.md`); 500 sanitizado para inesperado; verificar que nenhuma estratégia é instanciada nos caminhos 400/422 — conforme `contracts/chat-api.md` seções 1–2.

**Checkpoint**: US1+US2 completas — contrato HTTP fechado com erros tipados.

## Phase 5: User Story 3 — Registry de estratégias desacoplado (Priority: P3)

**Goal**: registry expõe nome→fábrica com deps por request; `reflect` decora na resolução; testes injetam fakes sem `.env`/rede.

**Independent Test**: registrar fake sob nome novo, chamar `/chat` com esse nome e com `reflect:true` — resposta e decoração corretas. Cenários 1–2 da spec.

### Tests for User Story 3 ⚠️

- [x] T012 [P] [US3] Ampliar `src/http/server.test.ts`: registry default coberto pelos testes anteriores; caso novo — registry custom `{custom:(deps)=>fake}` resolvido por `strategy:"custom"` e `reflect:true` produzindo decoração observável; afirmar que `.env`/env não é lido no caminho injetado (sem `OPENROUTER_API_KEY` no ambiente do teste) — conforme spec SC-006 e research R5.

### Implementation for User Story 3

- [x] T013 [US3] Revisar `src/agents/index.ts`: garantir que a leitura de env/modelo só ocorre quando o registry default é usado (lazy — `createModel` por request dentro da fábrica, nunca no import nem no `createChatServer` injetado); exports estáveis `createStrategyRegistry`, tipos `StrategyRegistry`/`RegistryDeps` — conforme research R5 e spec FR-008.

**Checkpoint**: US1+US2+US3 completas — API consumível e extensível via registry.

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Validação integral e smoke real.

- [x] T014 Executar `npx tsc --noEmit` e `npm test` verdes; revisar edge cases restantes (body vazio, HEAD/GET em /chat → 404 do Express, request concorrente compartilhando store).
- [x] T015 [P] Validar quickstart offline: `npm run serve` sobe com aviso de volatilidade (verificar log e matar), `npm run seed` inalterado.
- [x] T016 Smoke real autorizado (modelo free): `npm run serve` + `curl POST /chat` com e sem `reflect:true` + `{"strategy":"bogus"}` (422) + `{"message":42}` (400) — confirmar envelopes e trace com `critique`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: sem dependências.
- **Foundational (Phase 2)**: após setup — bloqueia handler e registry.
- **User Stories**: US1 precisa de T002/T003 + T005/T006; US2 continua `server.ts`/`server.test.ts` (sequencial a US1); US3 revisa `index.ts` (após T006).
- **Polish**: após todas.

### User Story Dependencies

- **US1 (P1)**: após Phase 2.
- **US2 (P2)**: mesmo `server.ts` — sequencial após US1.
- **US3 (P3)**: depende de T006 (registry) — refinamento, não reescrita.

### Parallel Opportunities

- T008, T009, T010 `[P]` (mesma suíte, blocos independentes — executar em sequência no mesmo arquivo).
- T005 e T006 tocam arquivos distintos — podem avançar em paralelo por pessoas diferentes.
- T012 depende da implementação US1/US2 para rodar.

---

## Matriz de rastreabilidade

| Requisito | Tarefas |
|---|---|
| FR-001 POST /chat + body schema | T003, T005, T008 |
| FR-002 defaults react/false | T003, T004 |
| FR-003 200 {answer, trace, metrics} | T004–T005 |
| FR-004 400 + issues zod | T005, T008, T011 |
| FR-005 422 estratégia | T002, T006, T009, T011 |
| FR-006 reflect → withReflection | T004, T006, T012 |
| FR-007 timeout 180s → 504 | T005, T010–T011 |
| FR-008 registry nome→fábrica | T006, T012–T013 |
| FR-009 MemoryStore por processo | T007, T015 |
| FR-010 códigos públicos sanitizados | T002, T005, T011 |
| SC-001 200 fake sem rede | T004–T005 |
| SC-002 400 issues | T008, T011 |
| SC-003 422 nome | T009, T011 |
| SC-004 504 + abort | T010–T011 |
| SC-005 reflect ≡ arena | T004, T012 |
| SC-006 tudo sem rede/env | T004, T008–T010, T012 |

Campos canônicos: T003 cita `ChatRequest.message`/`strategy`/`reflect`; T005 cita `ChatResponse` e `ChatError.issues`; T002 cita `ChatError` (`STRATEGY_NOT_FOUND`); T011 cita `CHAT_TIMEOUT_MS`. Nenhum campo de banco futuro vira tarefa antecipada.

## Implementation Strategy

### MVP First

Phase 1–3: endpoint funcional com 200 + reflect via registry — MVP da feature.

### Incremental Delivery

US1 (endpoint + registry base) → US2 (erros tipados completos) → US3 (registry extensível/lazy) → Polish com smoke real.

## Notes

- Total: 16 tarefas; setup 1, fundação 2, US1 4, US2 4, US3 2, polish 3.
- Express já instalado — nenhuma dependência nova; `postgres`/`sequelize` fora de escopo.
- Nenhum código/teste executável é rodado por /speckit.tasks. O smoke de T016 usa rede real somente na execução (autorizado).
- Não ler `.env`, imprimir segredos, rodar sudo, git push ou operações destrutivas. Não usar subagentes sem solicitação explícita.
- Hook de extensão: `.specify/extensions.yml` ausente; nenhum before/after_tasks registrado.
- Próximo passo sugerido: /speckit.analyze ou /speckit.implement após revisão humana.
