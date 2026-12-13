# Tasks: Núcleo de raciocínio do OpsPilot

**Input**: Design em `specs/001-reasoning-core/`.
**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contratos](contracts/reasoning-and-cli.md), [quickstart.md](quickstart.md) e `.specify/memory/constitution.md`.
**Tests**: Obrigatórios pela spec/constituição. Escrever e observar falha do teste antes de implementar a funcionalidade correspondente; terminar cada fatia com testes/typecheck verdes.
**Organization**: Histórias P1 primeiro. Entre as P2, US4 (seed) precede US3 (arena) por dependência do inicializador comum. Somente tarefas documentadas nesta etapa, nenhuma implementada.

## Format: `[ID] [P?] [Story] Description`

- `[P]` indica arquivos distintos que podem ser trabalhados em paralelo após os pré-requisitos declarados; não autoriza subagentes nem execução concorrente de tarefas que alteram o mesmo arquivo.
- `[US1]`–`[US4]` correspondem às histórias da spec, independentemente da ordem das fases.
- Caminhos são relativos à raiz de ops-pilot. Cada checkbox só será marcado após execução e validação real.

## Path Conventions

Projeto único: runtime e testes colocalizados em `src/`; design em `specs/001-reasoning-core/`; scripts em `package.json`. Arquivos de teste adicionais seguem `src/**/*.test.ts`.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Preparar o alvo existente, sem reinicializar o projeto ou instalar infraestrutura de banco.

- [x] T001 Conferir compatibilidade com Node 22 LTS, alinhar `@types/node` ao major 22 por npm em `package.json`/`package-lock.json`, selecionando versão estável publicada há pelo menos sete dias; não alterar políticas de segurança nem atualizar outras dependências sem necessidade.
- [x] T002 Conferir a estrutura proposta de `src/` e a inclusão dos testes em `tsconfig.json`; preservar ESM/NodeNext strict e os scripts existentes de `package.json`, sem implementar servidor HTTP, benchmark ou adaptador PostgreSQL.

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Estabelecer contratos, entidades e dependências de teste compartilhadas antes das histórias.

- [x] T003 Escrever testes de schemas em `src/models/entities.test.ts` que rejeitem valores fora das regras de Service, Alert e Incident e validem relações entre status e horários, conforme `data-model.md` nas seções Service, Alert e Incident.
- [x] T004 Implementar tipos e schemas em `src/models/entities.ts`, citando como fonte canônica `data-model.md`: Service.id, Service.name; Alert.id, Alert.serviceId, Alert.description, Alert.severity, Alert.status, Alert.createdAt; Incident.id, Incident.title, Incident.serviceId, Incident.severity, Incident.status, Incident.createdAt, Incident.resolvedAt; fazer T003 passar sem duplicar regras conflitantes nos consumidores.
- [x] T005 [P] Criar classes próprias e tradução sanitizada de códigos em `src/domain/errors.ts`, cobrindo validação, referências inexistentes, store/seed, configuração/modelo, MODEL_TIMEOUT, orçamento/passos e cancelamento de `contracts/reasoning-and-cli.md`.
- [x] T006 Definir StorePort assíncrono e DTOs em `src/models/store.ts`, com operações de domínio e inserção/verificação atômica de fixtures de `data-model.md` na seção StorePort; sem tipos Sequelize, Maps públicos ou seleção de contexto/banco na porta.
- [x] T007 [P] Definir fixtures imutáveis e fábricas de cópias em `src/seed/fixtures.ts`, usando exatamente os dados e horários de `data-model.md` na seção Fixtures e seed; cinco serviços, seis alertas, sem incidentes iniciais.
- [x] T008 [P] Criar modelo/transporte fake programável e dependências de teste para IDs/clock em `src/testing/fake-model.ts`, sem acesso à rede ou configuração real; permitir respostas públicas, tool calls, structured output, falhas, timeout e cancelamento para a suíte de estratégias.

**Checkpoint**: Schemas testados e contratos compartilhados disponíveis; configuração real não executa em importações. T005 é independente de T004; T006 requer T004/T005; T007 requer T004; T008 pode avançar após setup.

## Phase 3: User Story 1 — Consultar alertas e gerenciar incidentes (Priority: P1) — MVP

**Goal**: Operações de domínio em MemoryStore sem banco/modelo externos.
**Independent Test**: Inserir fixtures pelo StorePort em teste e verificar filtros 3/3, abertura, resolução, validação, cópias defensivas e estado isolado por instância. Não depender do comando de seed de US4.

### Tests for User Story 1

- [x] T009 [P] [US1] Escrever testes em `src/models/memory-store.test.ts` para consultas ordenadas, Maps privados, cópias de entrada/saída, instâncias independentes, inserção atômica de fixtures, conflitos sem alterações parciais e invariantes de `data-model.md` nas seções Service, Alert, Incident e StorePort.
- [x] T010 [P] [US1] Escrever testes em `src/services/operational-service.test.ts` para abrir/resolver, incidente ausente, serviço ausente, resolução repetida preservando resolvedAt, títulos iguais gerando IDs distintos e nenhuma alteração automática dos alertas.
- [x] T011 [P] [US1] Escrever testes em `src/agents/tools.test.ts` para os três schemas strict de ferramentas, chaves extras, valores inválidos, DTOs e erros traduzidos sem mutação, usando store/service simulados quando necessário.

### Implementation for User Story 1

- [x] T012 [US1] Implementar Maps privados e cópias defensivas em `src/models/memory-store.ts`, respeitando `data-model.md`: Service.id/Service.name únicos, Alert.id/Alert.serviceId, Incident.id/Incident.serviceId e Incident.status/Incident.resolvedAt; incluir lote atômico insert-if-absent, sem singleton, disco ou awaits que exponham alteração parcial; fazer T009 passar.
- [x] T013 [US1] Implementar OperationalService em `src/services/operational-service.ts` dependente de StorePort, com regras de referência e transição de `data-model.md`: Incident.title, Incident.serviceId, Incident.severity, Incident.status, Incident.createdAt e Incident.resolvedAt; IDs/relógio injetáveis e falhas de domínio próprias; fazer T010 passar.
- [x] T014 [US1] Implementar tools LangChain em `src/agents/tools.ts` chamando OperationalService, reutilizando os schemas de `src/models/entities.ts` e inputs definidos em `contracts/reasoning-and-cli.md`; sem acesso direto a Maps/ORM e sem configuração de modelo em import; fazer T011 passar.
- [x] T015 [US1] Executar testes de `src/models/memory-store.test.ts`, `src/services/operational-service.test.ts` e `src/agents/tools.test.ts` com `node --import tsx --test`, mais `npm run typecheck`, verificando runtime offline e novas instâncias sem incidentes anteriores.

**Checkpoint**: MVP de domínio entregue e testável programaticamente sem LLM; não confundir com arena completa.

## Phase 4: User Story 2 — Estratégias com limites e rastreabilidade (Priority: P1)

**Goal**: ReAct e grafo planejado retornam contrato comum com trace e métricas, respeitando orçamento compartilhado.
**Independent Test**: Modelo/transporte fake exercita ambas as estratégias com tools simuladas e sem depender da CLI ou do seed standalone.

### Tests for User Story 2

- [x] T016 [P] [US2] Escrever testes em `src/agents/trace.test.ts` para os seis tipos de eventos, seq, correlação action/observation, observação de tool inválida sem action, deduplicação, JSON estável, exactly-once answer, sanitização e ausência de reasoning privado.
- [x] T017 [P] [US2] Escrever testes em `src/agents/budget.test.ts` para N = 1, 2 e 16, reserva síncrona, falha enviada contada, tentativa N+1 bloqueada antes do envio e orçamento compartilhado entre componentes.
- [x] T018 [P] [US2] Escrever testes em `src/agents/model.test.ts` para fábrica única, ambiente explícito de teste, import lazy, baseURL/temperatura/retries/timeout, transporte instrumentado, configuração ausente sanitizada, AbortSignal pré-abortado e em andamento, timeout de 60s via relógio fake com failed/MODEL_TIMEOUT, contagem da tentativa enviada, ausência de retry e precedência do cancelamento explícito sobre timeout, sem usar credenciais reais.
- [x] T019 [P] [US2] Escrever testes ReAct em `src/agents/react.test.ts` com tool calls múltiplas serializadas, mensagens públicas, falhas, limite, conclusão válida na última chamada permitida, cancelamento bloqueando ferramentas ainda não iniciadas sem rollback das concluídas e término sem chamada extra; usar fake que passe pelo caminho de orçamento, não um contador divergente de testes.
- [x] T020 [P] [US2] Escrever testes do grafo em `src/agents/plan-and-execute.test.ts` para plano vazio/inválido/acima do limite, executor de um passo, replanner após cada passo, conclusão por lista vazia, oito passos cumulativos e orçamento comum; cobrir estrutura antes de capacidade, revisão válida com trabalho adicional após 8 → step_limit, saída malformada → failed/MODEL_OUTPUT_INVALID, excesso de capacidade antes de 8 → MODEL_OUTPUT_INVALID, revisão sem budget → iteration_limit sem envio, resposta terminal válida na última chamada → completed, timeout → failed/MODEL_TIMEOUT e sinal explícito → cancelled.

### Implementation for User Story 2

- [x] T021 [US2] Implementar ReasoningStrategy, resultado e união discriminada de eventos em `src/agents/contracts.ts` e coletor/formatter em `src/agents/trace.ts`, conforme `data-model.md` na seção ReasoningResult e TraceEvent e `contracts/reasoning-and-cli.md` nas seções 1–2; preservar métricas finitas e ordem/correlação, fazendo T016 passar.
- [x] T022 [US2] Implementar BudgetController em `src/agents/budget.ts`, com reserva por tentativa enviada, sem envio após N e sem depender de callbacks ou recursionLimit como barreira exclusiva; fazer T017 passar.
- [x] T023 [US2] Implementar leitura lazy de propriedades selecionadas e schemas de ambiente do modelo em `src/config/env.ts`; não ler arquivo `.env`, serializar process.env completo, exigir banco ou disparar configuração por import.
- [x] T024 [US2] Implementar fábrica ChatOpenAI em `src/agents/model.ts` com OpenRouter Chat Completions, temperatura zero, retries desativados e transporte instrumentado por budget; receber AbortSignal opcional por dependência sem mudar run(input), distinguir timeout interno de 60s (failed/MODEL_TIMEOUT) de cancelamento explícito (cancelled/EXECUTION_CANCELLED), propagar sinal ao request e respeitar a precedência aprovada; usar a mesma fábrica para todos os componentes, fazendo T018 passar.
- [x] T025 [US2] Implementar ReAct pré-construído em `src/agents/react.ts` com tools de US1, serialização efetiva de chamadas, coleta de eventos públicos e orçamento de T022/T024; sem responseFormat final que adicione request oculto, fazendo T019 passar.
- [x] T026 [US2] Definir estado e schemas planner/replanner em `src/agents/plan-and-execute.ts`, citando `data-model.md`: PlanState.input, PlanState.remainingSteps, PlanState.completedSteps, PlanState.executedSteps e PlanState.answer; validar estrutura e combinação steps/answer antes da capacidade dinâmica, classificando saída inválida, conclusão, step_limit após 8 e excesso inválido antes de 8 conforme precedência da seção 4 dos contratos.
- [x] T027 [US2] Implementar StateGraph planner → executor → replanner → executor/END em `src/agents/plan-and-execute.ts`, usando T026, subexecução ReAct e budget compartilhado; impedir nono executor e reparos/retries ocultos, fazendo T020 passar.
- [x] T028 [US2] Consolidar finalização local e estados de erro/limite em `src/agents/trace.ts`, `src/agents/react.ts` e `src/agents/plan-and-execute.ts`, com exatamente um answer, métricas preservadas e nenhum request extra para resposta final; não substituir conclusão válida na última chamada por iteration_limit, distinguir revisão sem budget, step_limit, MODEL_OUTPUT_INVALID, MODEL_TIMEOUT e cancelamento conforme contratos, bloquear tools não iniciadas sem rollback, deixar ferramenta em voo concluir e registrar sua observation e ampliar os testes T016/T019/T020 antes dos ajustes necessários.
- [x] T029 [US2] Executar toda a suíte de `src/agents/*.test.ts` com modelos fake, repetir runs na mesma estratégia verificando budgets/traces novos, confirmar zero rede/segredos e executar `npm run typecheck`.

**Checkpoint**: Ambas as estratégias verificadas independentemente da CLI e de OpenRouter real; configuração real do provedor não é validada por esses testes offline.

## Phase 5: User Story 4 — Preparar dados de demonstração (Priority: P2)

**Goal**: Inicializador comum idempotente e comando de seed offline, com aviso explícito de volatilidade.
**Independent Test**: Semear a mesma instância duas vezes, preservar incidente já aberto e verificar outra instância limpa; processo standalone relata 5/6/0 e 3/3 sem modelo.

### Tests for User Story 4

- [x] T030 [US4] Escrever testes em `src/seed/seed.test.ts` para SeedService com fixtures exatas, idempotência por instância, preservação de incidentes, conflito sem alteração parcial e relatório inseridos/existentes/volatilidade de `data-model.md` na seção Fixtures e seed.

### Implementation for User Story 4

- [x] T031 [US4] Implementar SeedService em `src/services/seed-service.ts` usando StorePort e `src/seed/fixtures.ts`, validando/verificando lote antes de inserir faltantes e sem sobrescrever registros divergentes; fazer T030 passar.
- [x] T032 [US4] Ampliar `src/seed/seed.test.ts` com testes do controller e subprocesso `src/seed/run.ts`, sem ambiente secreto, exigindo contagens e aviso de que o estado não estará disponível para outro processo.
- [x] T033 [US4] Implementar `src/controllers/seed-controller.ts` e composition root fino em `src/seed/run.ts`, criando MemoryStore temporário e chamando SeedService, sem imports/configuração OpenRouter ou banco; fazer T032 passar.
- [x] T034 [US4] Adicionar `seed = "tsx src/seed/run.ts"` em `package.json`, sem dotenv ou carregamento de ambiente desnecessário; preservar os demais scripts e o lockfile consistente.
- [x] T035 [US4] Executar `src/seed/seed.test.ts` e verificar `package.json` com `npm run typecheck`; reservar a execução final obrigatória de `npm run seed` para T045, após integrar a arena.

**Checkpoint**: Seed reutilizável pela arena. Não alegar persistência entre comandos; dois processos de seed não demonstram idempotência na mesma instância.

## Phase 6: User Story 3 — Comparar estratégias na arena (Priority: P2)

**Goal**: CLI compara uma ou mais estratégias com estado inicial igual e isolado e imprime traces/métricas.
**Independent Test**: Arena com factories de estratégias fake e MemoryStores novos, sem API externa; verificar parsing, saída, estado e exit codes.

### Tests for User Story 3

- [x] T036 [P] [US3] Escrever testes em `src/cli/options.test.ts` para input posicional, seleção/defaults, alias --max-interations, limite canônico, valores iguais/divergentes, opções repetidas/desconhecidas, duplicatas, nomes vazios e help, conforme seção 5 dos contratos.
- [x] T037 [P] [US3] Escrever testes em `src/services/arena-service.test.ts` com estratégias fake para mesma entrada/fixtures, store por estratégia/run, ausência de compartilhamento mutável, semeadura automática, continuação após falha/timeout/limite e cancelamento explícito interrompendo a ativa e impedindo estratégias restantes, sem resultados fabricados ou rollback.
- [x] T038 [P] [US3] Escrever testes em `src/controllers/arena-controller.test.ts` para header storage=in-memory/volatile=true, resposta/trace/métricas por estratégia, mensagens sanitizadas, exit codes 0/1/2/130 e rejeição antes de configurar ou chamar modelo; testar primeiro SIGINT com controlador/request fake, sinal injetado já abortado → 130, segundo SIGINT → saída imediata sem finalização elegante, cancelamento dominando agregado com falha anterior, preservação dos eventos/métricas disponíveis, bloqueio das estratégias restantes e remoção do listener ao finalizar; prever teste do entrypoint para help sem segredos e cancelamento por Ctrl+C com transporte local simulado, sem OpenRouter.

### Implementation for User Story 3

- [x] T039 [US3] Implementar parseArgs nativo e Zod em `src/cli/options.ts`, conforme seção 5 dos contratos, sem usar shell ou biblioteca nova; fazer T036 passar.
- [x] T040 [US3] Implementar ArenaService em `src/services/arena-service.ts`, injetando StorePort/strategy factories e SeedService de US4, criando store novo por estratégia, semeando e executando sequencialmente sem vazar mutações; propagar o sinal da comparação, não iniciar restantes após cancelamento explícito e continuar somente em falha/timeout/limite isolado; fazer T037 passar.
- [x] T041 [US3] Implementar `src/controllers/arena-controller.ts` e composition root `src/arena.ts`, conectando parsing, services, tools, model factory lazy e formatter; respeitar Controller → Service → Model, header volátil e códigos de saída de T038; controller gerencia AbortController da comparação, captura primeiro SIGINT, cancela a ativa, impede restantes e retorna 130 com resultados disponíveis para qualquer cancelamento explícito (SIGINT ou sinal injetado), dominando falhas anteriores; segundo SIGINT sai imediatamente com 130; removendo listener ao finalizar; timeout é failed/MODEL_TIMEOUT com exit 1, nunca cancelamento geral.
- [x] T042 [US3] Executar testes de `src/cli/options.test.ts`, `src/services/arena-service.test.ts` e `src/controllers/arena-controller.test.ts`, incluindo subprocesso de help, duas execuções fake com estado inicial idêntico, timeout isolado permitindo próxima estratégia, cancelamento via SIGINT ou sinal injetado com saída 130 e nenhuma estratégia posterior iniciada; usar fakes/timeout controlado e verificar `npm run typecheck` sem consumir OpenRouter.

**Checkpoint**: Todas as histórias integradas, runtime exclusivamente in-memory e testes independentes de rede/banco.

## Phase 7: Polish & Cross-Cutting Concerns

- [x] T043 Revisar sanitização e isolamento em `src/agents/model.test.ts`, `src/agents/trace.test.ts` e `src/controllers/arena-controller.test.ts`, adicionando regressões antes de eventuais ajustes para garantir que erros não exponham segredo fictício, payload SDK bruto ou reasoning privado; sem ler credenciais reais.
- [x] T044 Executar `npm run typecheck`, `npm test` e `node --import tsx --test "src/**/*.test.ts"` no alvo Node 22 conforme `specs/001-reasoning-core/quickstart.md`; corrigir regressões pelos respectivos testes e manter bloqueio explícito se runtime/permissão impedirem verificação, sem declarar sucesso não executado.
- [x] T045 Executar `npm run seed` ao final, conferir saída real de `src/seed/run.ts` com 5 serviços/6 alertas/0 incidentes e 3 firing/3 resolved mais aviso de volatilidade; não chamar banco/API nem alegar dados disponíveis no processo seguinte.
- [x] T046 Conferir exemplos/comandos de `specs/001-reasoning-core/quickstart.md` contra a entrega, ajustar apenas discrepâncias verificadas e atualizar checkboxes de `specs/001-reasoning-core/tasks.md` com resultados reais; smoke test OpenRouter somente com autorização explícita, senão relatar como não realizado.

## Dependencies & Execution Order

### Phase Dependencies

```text
Setup (T001–T002)
  → Foundational (T003–T008)
    → US1 (T009–T015)
      ├→ US2 (T016–T029) ────────────────┐
      └→ US4 (T030–T035) ────────────────┤
                                        → US3 (T036–T042)
                                          → Polish (T043–T046)
```

T003 deve falhar antes de T004; T006 depende de T004/T005; T007 depende de T004. T008 só exige setup e contratos do design, mas precisa estar pronto antes dos testes de US2. Todas as histórias aguardam a fundação completa.

### User Story Dependencies

- US1: depende apenas da fundação; usa inserção de fixtures pelo StorePort no teste, não comando SeedService ainda inexistente.
- US2: integração usa tools de US1; testes de estratégia podem usar ferramentas simuladas. T021/T022 antes de T024/T025; T023 antes de T024; T025/T026 antes de T027; T028 após ambas as estratégias. T029 verifica a história integrada.
- US4: depende do store de US1, sem depender de LLM/US2. Pode avançar junto com US2 em arquivos distintos; T032 antes de T033, T033 antes de T034/T035.
- US3: integração depende de US1, US2 e US4. T036–T038 podem ser preparados com fakes após a fundação, mas conclusão só após T029/T035; T039 antes de T041 e T040 antes de T041.
- Polish: depende de todas as histórias. T045 é obrigatório e offline; consumo remoto nunca automático.

### Within Each User Story

Escrever os testes da funcionalidade, observar sua falha, implementar e tornar a fatia verde. Tipos/modelos precedem services; services precedem controllers; entrypoints apenas compõem dependências. Preservar cada checkpoint funcional e usar commits pequenos se solicitados; este arquivo não autoriza commit ou push automático.

### Parallel Opportunities and Examples

- Fundação: T005 (erros) e T008 (fake) não conflitam com schemas de T004; T007 só começa após T004.
- US1: T009, T010 e T011 em arquivos distintos. Implementações seguem dependências store → service → tools, não simultaneamente sobre arquivos compartilhados.
- US2: T016–T020 são testes em arquivos distintos e podem ser preparados em paralelo com contratos estabilizados. Depois de T021, T022 (budget) e T023 (env) não conflitam. T026 pode ser definido junto com T025 porque são arquivos distintos; T027 aguarda ambos.
- US4: T030 (seed.test.ts) pode avançar junto com T016 (trace.test.ts) de US2 após US1. Dentro da US4, controller e script em T033 são arquivos diferentes após contrato e service de T031, mas T032 deve falhar antes deles. Não paralelizar duas edições de seed.test.ts.
- US3: T036, T037 e T038 podem ser escritos em paralelo; T039 (options.ts) e T040 (arena-service.ts) são independentes após testes/pré-requisitos. T041 aguarda os dois.
- Não executar edições concorrentes de package.json/lockfile nem de trace.ts/estratégias em T028 e outras tarefas.

## Coverage and Constraint Traceability

| Requisito | Tarefas principais |
| --- | --- |
| FR-001 contrato comum | T019–T021, T025–T029 |
| FR-002 trace | T016, T021, T025, T028 |
| FR-003 métricas | T017–T018, T022, T024, T028–T029 |
| FR-004 modelo central | T018, T023–T024 |
| FR-005 consulta | T009–T014 |
| FR-006 abertura | T010–T014 |
| FR-007 resolução | T009–T014 |
| FR-008 memória inicial | T006–T007, T009, T012, T037, T040 |
| FR-009 seed e execução | T007, T030–T035, T040, T045 |
| FR-010 ReAct | T019, T024–T025, T028–T029 |
| FR-011 grafo planejado | T020, T026–T029 |
| FR-012 limites | T017–T020, T022, T024–T029 |
| FR-013 arena | T036–T042 |
| FR-014 fronteiras/erros | T003–T005, T010–T014, T023, T036–T043 |
| FR-015 testes offline | T008–T011, T016–T020, T030, T032, T036–T038, T043–T044 |
| FR-016 camadas e verificações | T006, T013–T015, T029, T035, T040–T044 |
| FR-017 precedência de término | T019–T020, T026–T028 |
| FR-018 cancelamento explícito e Ctrl+C | T018–T020, T024, T028, T037–T042 |
| FR-019 timeout e códigos de saída | T005, T018, T020, T024, T028, T037–T042 |

Campos canônicos: T004 cita todos os campos de Service/Alert/Incident definidos em data-model.md; T012/T013 reforçam invariantes comportamentais; T026 cita todos os campos nomeados de PlanState. Contratos transitórios de resultado/eventos são implementados em T021 e verificados em T016–T020. Nenhum campo de banco futuro vira tarefa de implementação antecipada.

## Implementation Strategy

### MVP First

Concluir setup/fundação e US1, validar operações programaticamente com fixtures sem rede. Esse é o MVP de domínio, não uma CLI com LLM já pronta. Para demo standalone com dados iniciais, adicionar US4; para raciocínio, concluir US2; para comparação interativa, adicionar US3.

### Incremental Delivery

US1 entrega domínio/store → US4 adiciona seed demonstrável e US2 adiciona estratégias (podem avançar separadamente) → US3 integra arena → Polish confirma runtime alvo, executa seed e registra limites de validação. Prioridade de US2 permanece P1; US4 pode antecipar por dependência técnica da arena sem deslocar escopo para banco.

## Notes

- Total: 46 tarefas; setup 2, fundação 6, US1 7, US2 14, US4 6, US3 7, polish 4.
- PostgreSQL/Sequelize permanece evolução posterior, fora dos checkboxes desta feature; MemoryStore ficará então só em mocks. Não instalar pg, adicionar DATABASE_URL, migrations ou persistência em arquivo agora.
- Nenhum código, seed, teste executável, instalação ou acesso externo é realizado por /speckit.tasks.
- Não ler `.env`, imprimir segredos, rodar sudo, git push ou operações destrutivas. Não usar subagentes sem solicitação explícita.
- Hook de extensão: `.specify/extensions.yml` ausente na geração; nenhum before_tasks/after_tasks registrado nesse arquivo.
- Próximo passo sugerido: /speckit.analyze para revisão cruzada ou /speckit.implement após revisão humana.
