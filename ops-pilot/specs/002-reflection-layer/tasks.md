# Tasks: Camada Reflection

**Input**: Design em `specs/002-reflection-layer/`.
**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contrato](contracts/reflection.md), [quickstart.md](quickstart.md), `.specify/memory/constitution.md` e os artefatos implementados da feature 001.
**Tests**: Obrigatórios pela spec/constituição. Escrever e observar falha do teste antes de implementar a funcionalidade correspondente; terminar cada fatia com testes/typecheck verdes.
**Organization**: Histórias em ordem P1 → P2 → P3. A fundação estende o contrato comum com `ctx.budget` — pré-requisito do decorador. Somente tarefas documentadas nesta etapa, nenhuma implementada.

## Format: `[ID] [P?] [Story] Description`

- `[P]` indica arquivos distintos que podem ser trabalhados em paralelo após os pré-requisitos declarados; não autoriza subagentes nem execução concorrente de tarefas que alteram o mesmo arquivo.
- `[US1]`–`[US3]` correspondem às histórias da spec.
- Caminhos são relativos à raiz de ops-pilot. Cada checkbox só será marcado após execução e validação real.

## Path Conventions

Projeto único: runtime e testes colocalizados em `src/`; design em `specs/002-reflection-layer/`; scripts em `package.json`. Novo código em `src/agents/reflection.ts` e `src/agents/reflection.test.ts`; extensões pontuais em arquivos existentes.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirmar a base da feature 001 íntegra antes de estendê-la; nenhuma dependência nova é necessária.

- [ ] T001 Confirmar baseline verde da feature 001 (`npm test` e `npx tsc --noEmit`) e revisar `src/agents/contracts.ts`, `src/agents/trace.ts`, `src/agents/react.ts`, `src/agents/plan-and-execute.ts`, `src/agents/model.ts` e `src/testing/fake-model.ts` como pontos de extensão; nenhuma instalação nem alteração de dependência.

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Extensão retrocompatível do contrato comum para compartilhamento de orçamento — bloqueia o decorador e, portanto, todas as histórias.

**⚠️ CRITICAL**: Nenhuma história pode começar antes desta fase.

- [ ] T002 Estender `ReasoningStrategy` em `src/agents/contracts.ts` com `run(input, ctx?: { budget?: BudgetController })` conforme `data-model.md` na seção RunContext (campo `RunContext.budget`), preservando retrocompatibilidade: sem `ctx`, cada `run()` cria o próprio `BudgetController(maxIterations)` como hoje.
- [ ] T003 [P] Ampliar `TraceCollector` em `src/agents/trace.ts` para aceitar eventos iniciais existentes e continuar a numeração `seq` a partir deles, conforme `contracts/reflection.md` seção 5 (trace contínuo a partir da base).
- [ ] T004 Aplicar `ctx.budget` em `src/agents/react.ts`: usar o controlador injetado quando presente, criando um novo caso contrário; suíte existente deve permanecer verde sem alterações de comportamento observável.
- [ ] T005 [P] Aplicar `ctx.budget` em `src/agents/plan-and-execute.ts` com a mesma regra de T004.

**Checkpoint**: `run(input, ctx?)` e `TraceCollector(existing)` disponíveis; suíte da feature 001 permanece verde (T004/T005 não podem mudar resultados observáveis sem `ctx`).

## Phase 3: User Story 1 — Decorador de reflexão sobre qualquer estratégia (Priority: P1) — MVP

**Goal**: `withReflection` avalia a resposta da base com crítico estruturado `{approved, feedback}` e regenera com feedback até aprovação ou `maxReflection` (padrão 2) rodadas — sem reexecutar ferramentas.

**Independent Test**: Executar uma estratégia decorada com `FakeChatModel` roteirizado e verificar: aprovação imediata devolve a resposta da base; reprovação gera nova resposta com o feedback; esgotamento devolve a última resposta. Critérios 1–4 da spec.

### Tests for User Story 1 ⚠️

> **NOTE: Escrever estes testes PRIMEIRO e observar a falha antes de implementar.**

- [ ] T006 [US1] Escrever testes em `src/agents/reflection.test.ts` cobrindo os cenários 1–4 da spec: aprovação no primeiro crítico devolve a resposta da base sem regeneração; reprovação seguida de aprovação produz resposta revisada com o feedback no contexto da segunda geração; `maxReflection` (padrão 2) esgotado devolve a última resposta com `completed`; base `failed`/`cancelled`/limite passa intacta sem chamadas extras; veredito fora do schema resulta em `failed` com `MODEL_OUTPUT_INVALID` e a tentativa conta em `llmCalls` — conforme `contracts/reflection.md` seções 2, 3 e 7.

### Implementation for User Story 1

- [ ] T007 [US1] Implementar `withReflection` em `src/agents/reflection.ts`: schema do veredito com `z.strictObject` citando `data-model.md` como fonte canônica de `ReflectionVerdict.approved` e `ReflectionVerdict.feedback`; opções do decorador citando `ReflectionOptions.maxReflection` (inteiro positivo, padrão 2, conta rodadas de regeneração); orçamento único do run decorado via `budget = ctx.budget ?? BudgetController(maxIterations)` passado à base por `run(input, { budget })`; ciclo avaliar→regenerar do `contracts/reflection.md` seção 2.
- [ ] T008 [US1] Implementar em `src/agents/reflection.ts` o crítico e a regeneração: chamada de modelo por avaliação via transporte instrumentado com extração/validação do JSON `{approved, feedback}` (padrão do parser do planner, sem `withStructuredOutput`); prompt do crítico avaliando resposta × observações do trace; regeneração como revisão **textual** com input, resposta anterior, feedback e observações serializadas, **sem** executar ferramentas (`contracts/reflection.md` seções 3–4; SC-004).
- [ ] T009 [US1] Implementar a semântica de término em `src/agents/reflection.ts`: aprovação encerra com a resposta avaliada; esgotamento devolve a última regeneração com `completed`; resultado base ≠ `completed` retorna intacto; precedência de estados e códigos públicos herdados da feature 001 (`contracts/reflection.md` seção 7; FR-009, FR-013).

**Checkpoint**: US1 completa e testável de forma independente — decorador funciona sobre qualquer `ReasoningStrategy` com modelo fake.

## Phase 4: User Story 2 — Visibilidade no trace e métricas agregadas (Priority: P2)

**Goal**: Um evento `critique` por avaliação no trace e métricas somando todas as chamadas do run decorado.

**Independent Test**: Comparar trace e `llmCalls` de execução decorada vs. base: eventos `critique` por avaliação e contagem total (base + críticos + regenerações). Cenários 1–2 da spec.

### Tests for User Story 2 ⚠️

- [ ] T010 [P] [US2] Ampliar `src/agents/reflection.test.ts` com cenários de trace: exatamente um `critique` por avaliação (dois no caso reprovação→aprovação), `content` público do veredito, `remainingSteps: []`, `seq` contínuo a partir do trace da base e evento `answer` terminal refletindo a resposta devolvida — conforme `contracts/reflection.md` seção 5 e SC-001/SC-002.
- [ ] T011 [P] [US2] Ampliar `src/agents/reflection.test.ts` com cenários de métricas e limites compartilhados: `llmCalls` = base + críticos + regenerações; `latencyMs` cobre o run inteiro; orçamento esgotado antes da próxima chamada → `iteration_limit` sem envio; avaliação aprovada na última chamada permitida permanece válida; timeout em chamada extra → `failed`/`MODEL_TIMEOUT` contando a tentativa; cancelamento durante crítico ou regeneração → `cancelled` sem novas rodadas — conforme `contracts/reflection.md` seções 6–7 e edge cases da spec.

### Implementation for User Story 2

- [ ] T012 [US2] Completar `src/agents/reflection.ts`: registrar `critique` por avaliação via `TraceCollector(eventos da base)` iniciado com o trace existente; compor `metrics` do resultado (`llmCalls` do `budget.count` compartilhado, `latencyMs` do relógio injetado cobrindo base + extras); propagar `signal`/timeout às chamadas extras e traduzir falhas aos status/códigos públicos da feature 001.

**Checkpoint**: US1+US2 completas — trace auditável e métricas agregadas verificadas em testes determinísticos.

## Phase 5: User Story 3 — Estratégias refletivas na arena (Priority: P3)

**Goal**: Arena aceita `reflect:react` e `reflect:plan-and-execute` em `--strategies`, com isolamento de store/orçamento e formatação iguais às demais.

**Independent Test**: Rodar a arena com `reflect:react` e `react` na mesma entrada e observar duas execuções independentes. Cenários 1–2 da spec.

### Tests for User Story 3 ⚠️

- [ ] T013 [P] [US3] Ampliar `src/cli/options.test.ts`: aceitar `reflect:react` e `reflect:plan-and-execute` em `--strategies`; rejeitar `reflect:bogus` e nomes vazios como uso inválido (exit 2) — conforme `contracts/reflection.md` seção 8 e FR-012.
- [ ] T014 [P] [US3] Ampliar `src/controllers/arena-controller.test.ts`: variante refletiva executa com store próprio semeado e orçamento isolado por estratégia; saída exibe `== reflect:react ==` com status/trace/métricas próprios; combinação de nomes base e `reflect:*` preserva a ordem solicitada e a independência entre execuções — conforme `contracts/reflection.md` seção 8 e SC-005.

### Implementation for User Story 3

- [ ] T015 [US3] Ampliar a whitelist de `--strategies` em `src/cli/options.ts` com `reflect:react` e `reflect:plan-and-execute` (FR-012); fazer T013 passar.
- [ ] T016 [US3] Despachar o prefixo `reflect:` em `src/controllers/arena-controller.ts`: resolver a base (`react`/`plan-and-execute`), envolver com `withReflection(base, deps)` recebendo `makeModel`, `maxIterations` e `signal` da execução; nome exibido é o solicitado; fazer T014 passar.

**Checkpoint**: US1+US2+US3 completas — variantes refletivas comparáveis lado a lado na arena.

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Validação integral e smoke real autorizado.

- [ ] T017 Executar `npx tsc --noEmit` e a suíte completa `npm test` verdes; revisar edge cases restantes (sinal já abortado na entrada do decorador, `maxReflection` inválido rejeitado como configuração inválida).
- [ ] T018 [P] Validar o quickstart offline (`quickstart.md`): suíte verde, `npm run seed` inalterado (`services=5 alerts=6 incidents=0`), `--help` e `reflect:bogus` → exit 2.
- [ ] T019 Smoke real autorizado no OpenRouter (modelo free): `npm run arena -- "Liste os alertas firing" --strategies react,reflect:react --max-iterations 10` com chamadas reais; confirmar `reflect:react` completed, eventos `critique` no trace e `llmCalls` maior que o da base; registrar resultado.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: sem dependências.
- **Foundational (Phase 2)**: após setup — BLOQUEIA todas as histórias (o decorador precisa de `ctx.budget`).
- **User Stories (Phase 3–5)**: após fundação; US2 continua no mesmo arquivo de US1 (`reflection.ts`/`reflection.test.ts`) e depende do decorador; US3 depende do decorador pronto.
- **Polish (Phase 6)**: após todas as histórias.

### User Story Dependencies

- **US1 (P1)**: após Phase 2 — sem dependência de outras histórias.
- **US2 (P2)**: mesmos arquivos de US1 — sequencial após US1.
- **US3 (P3)**: depende do decorador de US1; testes de options/controller podem ser escritos em paralelo com a implementação do decorador por outra pessoa.

### Within Each User Story

- Testes primeiro, observando falha antes da implementação.
- `reflection.ts` antes do wiring da arena.
- História completa (testes verdes) antes da próxima.

### Parallel Opportunities

- T003, T005 `[P]` entre si e com T004 (arquivos distintos, após T002).
- T010 e T011 `[P]` (mesma suíte de teste, blocos independentes — executar em sequência no mesmo arquivo).
- T013 e T014 `[P]` (arquivos de teste distintos).
- T017/T018 sequenciais; T019 último (rede real).

---

## Parallel Example: User Story 1

```bash
# Sequencial: T006 testes → T007/T008/T009 implementação no mesmo arquivo.
# Em US3, T013 e T014 podem ser escritos em paralelo por tocarem arquivos distintos.
```

---

## Matriz de rastreabilidade

| Requisito | Tarefas |
|---|---|
| FR-001 decorador sobre ReasoningStrategy | T002, T006–T007 |
| FR-002 execução base primeiro | T006–T007 |
| FR-003 crítico {approved, feedback} | T006–T008 |
| FR-004 mesmo modelo/orçamento/timeout/sinal | T002, T007, T011–T012 |
| FR-005 aprovação devolve resposta | T006, T009 |
| FR-006 regeneração sem ferramentas | T006, T008 |
| FR-007 parada approved/maxReflection (2) | T006–T007, T009 |
| FR-008 esgotamento devolve última resposta | T006, T009 |
| FR-009 base ≠ completed passa intacta | T006, T009 |
| FR-010 evento critique no trace | T003, T010, T012 |
| FR-011 métricas agregadas | T011–T012 |
| FR-012 nomes reflect:* na arena | T013–T016 |
| FR-013 códigos de erro públicos | T006, T009, T011–T012 |
| SC-001..SC-004 ciclos e sem ferramentas | T006, T008–T012 |
| SC-005 arena | T013–T016 |
| SC-006 offline determinístico + real | T006–T014, T017–T019 |

Campos canônicos: T007 cita `ReflectionVerdict.approved`, `ReflectionVerdict.feedback` e `ReflectionOptions.maxReflection` definidos em `data-model.md`; T002 cita `RunContext.budget`. Nenhum campo de banco futuro vira tarefa antecipada.

## Implementation Strategy

### MVP First

Concluir Setup + Foundational + US1: o decorador funciona sobre qualquer estratégia com modelo fake — é o MVP da feature.

### Incremental Delivery

US1 (decorador) → US2 (trace/métricas no mesmo arquivo) → US3 (arena) → Polish com smoke real autorizado.

## Notes

- Total: 19 tarefas; setup 1, fundação 4, US1 4, US2 3, US3 4, polish 3.
- Nenhuma dependência nova de npm; regeneração nunca reexecuta ferramentas (SC-004).
- Nenhum código, teste executável, instalação ou acesso externo é realizado por /speckit.tasks. O smoke de T019 usa rede real somente na execução (autorizado pelo usuário, modelo free).
- Não ler `.env`, imprimir segredos, rodar sudo, git push ou operações destrutivas. Não usar subagentes sem solicitação explícita.
- Hook de extensão: `.specify/extensions.yml` ausente na geração; nenhum before_tasks/after_tasks registrado nesse arquivo.
- Próximo passo sugerido: /speckit.analyze para revisão cruzada ou /speckit.implement após revisão humana.
