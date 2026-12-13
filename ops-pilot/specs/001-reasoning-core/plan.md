# Implementation Plan: Núcleo de raciocínio do OpsPilot

**Branch**: `master` (real; nenhuma criada) | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

**Input**: specs/001-reasoning-core/spec.md e revisão explícita do usuário: memória primeiro; PostgreSQL depois; memória exclusiva para mocks somente após essa adoção.

## Summary

Entregar ReAct e Plan-and-execute, ferramentas de alertas/incidentes, trace, métricas, arena e seed usando **MemoryStore como adaptador runtime inicial**. Definir StorePort para preservar regras e contratos quando PostgreSQL/Sequelize assumir como adaptador principal em uma fase posterior. Depois dessa troca, MemoryStore fica dedicado a mocks; não haverá fallback silencioso do banco.

A revisão substitui o desenho anterior de contexts persistentes na arena. Nesta entrega, instâncias independentes de MemoryStore resolvem o isolamento. Não instalar pg, criar migrações ou exigir banco agora. Somente documentos são atualizados nesta etapa.

## Technical Context

**Language/Version**: Node.js 22 LTS como alvo; TypeScript 7.0.2 ESM/NodeNext strict, ES2022. Ambiente observado Node 24.19.0; validar no alvo 22 na implementação e alinhar @types/node ao major 22.

**Primary Dependencies**: Zod 4.6.7; @langchain/core 1.5.2; @langchain/openai 1.8.6; @langchain/langgraph 1.7.7; tsx 4.23.15. Express, Sequelize e postgres permanecem instalados, mas sem inicialização ou importação de banco no caminho runtime inicial. Sem dotenv ou novas bibliotecas para armazenamento/CLI.

**Storage**: MemoryStore por instância, implementando StorePort. Mapas privados de serviços, alertas e incidentes; devolver cópias de DTOs. Sem singleton global, disco, arquivo JSON, conexão externa ou persistência entre processos. PostgreSQL/Sequelize é destino futuro, não aceite desta fase.

**Testing**: node:test e node:assert/strict via tsx; relógio, IDs e modelo/transporte injetáveis. Todos os testes desta fase são offline, incluindo seed e isolamento da arena; nenhum teste PostgreSQL necessário agora.

**Target Platform**: CLI Linux, Node 22 LTS.

**Project Type**: Biblioteca interna de estratégias e CLI; sem servidor HTTP nesta feature.

**Performance Goals**: Contagem exata de chamadas; orçamento N padrão 16; até oito passos cumulativos. Medir duração monotônica. Timeout remoto por tentativa 60s com cancelamento; não prometer latência do provedor nem determinismo com temperatura zero.

**Constraints**: Não ler `.env` pelo agente/código diretamente; configuração lazy por process.env e carregamento nativo opcional nos scripts. Não exibir segredos ou reasoning privado. Sem operações destrutivas ou consumo real da API nesta etapa.

**Scale/Scope**: Cinco serviços e seis alertas (3 firing/3 resolved), três tools, duas estratégias sequenciais, cópia independente das fixtures para cada run da arena. Seed e estado limitados ao processo.

## Constitution Check

| Gate | Antes da revisão | Após desenho | Evidência |
| --- | --- | --- | --- |
| Controller → Service → Model | PASS | PASS | CLI → ArenaController → ArenaService/OperationalService → StorePort/MemoryStore. |
| Zod na borda | PASS | PASS | CLI, ambiente selecionado, tools e saídas estruturadas. |
| Erros próprios | PASS | PASS | Validação, domínio, limites e provedor traduzidos no controller/finalizador. |
| Testes/typecheck | PASS como requisito | PASS como desenho | Test-first; suíte offline incluindo MemoryStore, seed, trace, orçamento e arena. |
| Segurança | PASS | PASS | Sem leitura de segredos, banco, deleção ou push. |
| Spec antes de código | PASS | PASS | Spec alinhada à nova decisão; sem implementação nesta etapa. |
| Pequeno/reversível | PASS | PASS | Fatias abaixo para posterior /speckit.tasks. |
| Armazenamento faseado | Divergência normativa identificada em C1 | PASS após emenda aprovada | Constituição formaliza MemoryStore inicial por StorePort e PostgreSQL/Sequelize posterior, com memória dedicada a mocks após a adoção. |

A constituição foi alinhada explicitamente à adoção faseada aprovada pelo usuário, sem remover a stack de destino ou alterar os sete princípios. Express é exigido quando houver interface HTTP. Não afirmar validação executável de código nesta fase documental.

## Project Structure

### Documentation (this feature)

```text
specs/001-reasoning-core/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/reasoning-and-cli.md
└── checklists/requirements.md
```

Não gerar tasks.md antes de /speckit.tasks.

### Source Code (repository root)

Estrutura proposta para a entrega inicial, ainda não criada:

```text
src/
├── arena.ts
├── agents/
│   ├── contracts.ts
│   ├── model.ts
│   ├── budget.ts
│   ├── tools.ts
│   ├── trace.ts
│   ├── react.ts
│   ├── plan-and-execute.ts
│   ├── budget.test.ts
│   ├── trace.test.ts
│   └── strategies.test.ts
├── controllers/
│   ├── arena-controller.ts
│   └── seed-controller.ts
├── services/
│   ├── operational-service.ts
│   ├── arena-service.ts
│   ├── seed-service.ts
│   └── operational-service.test.ts
├── models/
│   ├── entities.ts
│   ├── store.ts
│   ├── memory-store.ts
│   └── memory-store.test.ts
├── seed/
│   ├── fixtures.ts
│   ├── run.ts
│   └── seed.test.ts
├── config/env.ts
├── domain/errors.ts
├── cli/options.ts
└── testing/fake-model.ts
```

**Structure Decision**: MemoryStore fica em models porque é runtime agora, não apenas fake em testing. Fixtures são dados sintéticos comuns de seed/testes. Entry points são composition roots finos: controllers traduzem entradas/erros, services orquestram e modelos mantêm dados. Agents não conhecem implementação de armazenamento nem importam ORM. Configuração real nunca roda como efeito colateral de import.

## Phase 0 — Pesquisa

Decisões em [research.md](research.md): memória primeiro, volatilidade explícita, StorePort preservado, seed compartilhado, isolamento por instância, API ReAct existente embora deprecated, orçamento no transporte. A necessidade de driver pg pertence exclusivamente à futura adoção de Sequelize/PostgreSQL.

## Phase 1 — Desenho

### Domínio e armazenamento (FR-005–009, FR-014)

- StorePort assíncrono com listAlerts, getService, getIncident, createIncident, resolveIncident e operação atômica de inserir/verificar fixtures. Assinaturas assíncronas evitam mudar services quando entrar banco.
- MemoryStore mantém Maps privados; IDs e clock injetáveis. Nenhum mapa ou objeto interno escapa: copiar entradas/saídas profundamente. Não implementar adapter selection por ambiente nesta fase.
- OperationalService valida regras de serviço existente e transições. Tools Zod chamam esse service; CLI não toca store diretamente.
- SeedService usa fixtures fixas, valida o lote todo antes de aplicar, verifica conflitos sem sobrescrever e insere somente faltantes. Repetir na mesma instância não duplica nem remove incidentes. Falha não pode deixar lote parcialmente aplicado.
- Script `src/seed/run.ts` cria uma instância temporária, chama controller/service, imprime contagens 5/6/0 e 3/3, e informa que tudo será descartado ao encerrar. Não depende de OpenRouter nem DATABASE_URL.
- ArenaService cria e semeia um MemoryStore novo por estratégia usando o mesmo inicializador. Cada novo run começa nas mesmas fixtures; não reutiliza mutações de run anterior. Ao terminar o processo, todos os dados são perdidos.
- Não usar seed standalone como pré-requisito de dados da arena: os processos não compartilham memória. Na implementação executar o script de seed ao final para comprovar fixture e relatar resultado, não fingir persistência.

### Modelo e orçamento (FR-001–004, FR-012)

- ReasoningStrategy tem name e run(input: string), opções/dependências na construção, resultado com answer/trace/metrics/status. Cada run cria estado e orçamento próprios.
- Fábrica única em agents/model.ts: ChatOpenAI Chat Completions, configuration.baseURL do OpenRouter, OPENROUTER_API_KEY/MODEL selecionados de process.env, temperatura 0, retries 0 e timeout 60s.
- BudgetController reserva unidade sincronamente antes de cada request enviado no transporte, conta falhas enviadas e bloqueia N+1. Guardas de grafo melhoram o término; callbacks e recursionLimit não são a garantia exclusiva do orçamento.
- Desativar retries de SDK, LangChain e políticas adicionais de grafo. Não reparar saídas inválidas implicitamente com chamadas extras. Limites compartilhados entre planner, executor, subagentes e replanner do mesmo run.
- Relógio monotônico mede apenas run, incluindo ferramentas, sem custo do seed/setup da arena. Em falha/limite, finalizador produz resposta factual local sem outra chamada remota.
- Cada execução recebe AbortSignal opcional por dependência, preservando run(input). Sinal já abortado bloqueia requests e ferramentas; durante execução, propagar ao transporte e impedir tools enfileiradas ainda não iniciadas. Não desfazer mutações concluídas.
- Timeout por requisição de 60s usa sinal interno distinto: failed/MODEL_TIMEOUT, com tentativa enviada contada e sem retry. Cancelamento explícito observado durante execução ativa tem precedência, retorna cancelled/EXECUTION_CANCELLED e não pode ser confundido com qualquer AbortError do timeout. Resultados já finalizados não são alterados retroativamente.

### Estratégias e trace (FR-002, FR-010–011)

- ReAct usa createAgent do pacote langchain (API atual; createReactAgent de prebuilt era deprecated), encapsulado. Não passar responseFormat final que adiciona chamada oculta.
- Grafo planejado: planner → executor → replanner → executor/END. Planner retorna steps estruturados e validados. Executor resolve apenas o próximo passo via tools; replanner revisa após cada passo se há orçamento.
- Limite cumulativo de 8 executores concluídos, nunca reiniciado. Primeiro validar estrutura e combinação steps/answer; só depois capacidade restante. Replanner estruturalmente válido com lista vazia e answer válido conclui; com trabalho adicional após 8 passos gera step_limit antes de aplicar a capacidade dinâmica. Antes de 8, exceder capacidade é failed/MODEL_OUTPUT_INVALID, sem truncamento. Plano inicial vazio termina localmente; plano inicial >8 ou saída malformada falha explicitamente.
- Após o oitavo passo, permitir uma revisão terminal somente se há orçamento. Sem orçamento para essa revisão, retornar iteration_limit sem presumir conclusão. Uma resposta terminal válida na última chamada permitida é completed; trabalho adicional válido após 8 passos é step_limit mesmo quando a revisão gasta a última chamada. Esgotar budget não invalida uma resposta já recebida.
- Tools serializadas por fila/concorrência 1, mesmo que o modelo ignore parallel_tool_calls false. Não confiar só nessa opção remota.
- Coletor único por run normaliza mensagens públicas e tool events; action após validação e antes da execução, observation correlacionada por toolCallId. Deduplicar mensagens/callbacks para não registrar duas vezes. Somente finalizador adiciona answer.
- thought contém só mensagens públicas intermediárias, não reasoning privado. Formatter puro usa seq, JSON com chaves ordenadas e sem timestamps aleatórios. IDs e latência são fixáveis nos testes.

### CLI e erros (FR-013–016)

- parseArgs nativo + Zod; input posicional, --strategies, --max-iterations e alias solicitado --max-interations, conforme [contrato](contracts/reasoning-and-cli.md).
- Header informa armazenamento in-memory volátil e escopo por estratégia. Execução sequencial; falha, timeout ou limite de uma não impede as demais. Primeiro Ctrl+C é tratado pelo controller com AbortController da comparação inteira: cancelar a ativa e não iniciar as restantes. Identificar as não iniciadas sem fabricar resultados; remover o listener ao finalizar.
- Resultados das estratégias iniciadas exibem nome, status, resposta, trace, llmCalls e latencyMs. Erros sanitizados, nunca ambiente completo ou payload SDK bruto. Exit 0 para todas concluídas/help, 1 para falha/timeout/limite, 2 para uso/configuração inválidos e 130 para qualquer encerramento por cancelamento explícito (Ctrl+C ou sinal injetado já abortado), dominando o agregado mesmo com falha anterior. Segundo Ctrl+C força saída imediata com 130. Não executar request remoto só para finalizar cancelamento; ferramenta em voo conclui naturalmente e registra sua observation.
- Apenas execução real de estratégias exige OpenRouter; --help, seed e testes não exigem credenciais.

## Validation Strategy

| Validação offline | Cobertura |
| --- | --- |
| Seed 5/6/0 e filtros 3/3; repetição na mesma instância; conflito atômico | FR-005, FR-008–009 |
| Abrir/resolver, serviço ausente, ID ausente e resolução repetida | FR-006–007, FR-014 |
| Cópias defensivas, independência entre instâncias e nova sessão sem dados anteriores | FR-008, FR-013 |
| Contagem N = 1, 2, 16; falha conta; N+1 não enviada; orçamento compartilhado | FR-003–004, FR-012 |
| ReAct múltiplas tools, planner vazio/inválido, revisão e oito passos cumulativos | FR-010–011 |
| Todos os tipos de evento, correlação, deduplicação, formatação determinística, resposta única | FR-001–002, FR-015 |
| Flags/alias/conflitos, input inválido, help e continuação após falha | FR-013–014 |
| typecheck/test no alvo Node 22; executar script de seed sem rede e relatar contagens | FR-009, FR-016 |
| Estrutura antes de capacidade, revisão terminal após 8, última chamada e orçamento esgotado | FR-017 |
| AbortSignal pré-abortado/em andamento, Ctrl+C da comparação, fila bloqueada e exit 130 | FR-018 |
| Timeout 60s com relógio fake, MODEL_TIMEOUT, tentativa contada e próxima estratégia executada | FR-019 |

Test-first por fatia. Não adicionar testes PostgreSQL nesta entrega. Smoke test real de OpenRouter somente com autorização para consumo da API; sucesso unitário não comprova suporte do modelo escolhido. Ver [quickstart.md](quickstart.md).

## Sequência proposta para tarefas

1. Contratos, erros, schemas, fixtures e trace com testes.
2. StorePort e MemoryStore com testes de cópias, isolamento e atomicidade do seed.
3. OperationalService e SeedService, script seed, testes de ferramentas/domínio.
4. BudgetController, fábrica de modelo e transporte fake.
5. ReAct e coleta pública de eventos.
6. Planner/executor/replanner e testes de orçamento/oito passos.
7. Arena/controller, inicialização automática por estratégia e testes CLI.
8. Verificações offline/Node 22 e execução real do script de seed; smoke test remoto somente autorizado.

## Evolução posterior — PostgreSQL como principal

Fora do aceite desta feature inicial. Abrir revisão de spec/plano/tarefas própria para adicionar pg, configuração de banco, migrações e SequelizeStore, com testes de contrato compartilhados. Reutilizar StorePort, services, entidades e seed lógico. Definir então isolamento persistente de comparações, transações e retenção, sem antecipar tabela Context agora.

A composição de runtime trocará MemoryStore por SequelizeStore; MemoryStore permanecerá para mocks/testes e deixará de ser opção normal de execução. Falha no banco será explícita, sem fallback. Dados da fase em memória não serão migrados automaticamente: desaparecem ao encerrar o processo. Dependências Sequelize/postgres já instaladas não serão removidas nem pg instalado nesta revisão.

## Complexity Tracking

Sem infraestrutura persistente antecipada. StorePort é a única abstração de adaptador necessária para testes e futura troca; sem banco, contexts persistentes, framework de CLI, supervisor ou servidor HTTP nesta fase. Adoção faseada da stack foi solicitada explicitamente pelo usuário e está refletida na especificação.
