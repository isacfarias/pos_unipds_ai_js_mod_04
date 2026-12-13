# Data Model — Núcleo de raciocínio

## Fase inicial: estado em memória

MemoryStore implementa StorePort assíncrono e é usado no runtime e nos testes desta fase. Cada instância tem Maps privados; argumentos e retornos são copiados para não expor referências internas. Não existe banco, arquivo, tabela Context ou persistência entre processos nesta entrega.

### Service

| Campo | Regra |
| --- | --- |
| id | Slug estável, 1–64 caracteres, único na instância |
| name | Nome não vazio, até 120 caracteres, único na instância |

### Alert

| Campo | Regra |
| --- | --- |
| id | String estável, única na instância |
| serviceId | ID de Service existente na mesma instância |
| description | Texto não vazio, até 1000 caracteres |
| severity | low, medium, high ou critical |
| status | firing ou resolved |
| createdAt | ISO UTC; fixture com valor fixo |

list_alerts retorna ordem crescente por id. Resolver incidente não altera automaticamente status de alertas.

### Incident

| Campo | Regra |
| --- | --- |
| id | UUID gerado ao abrir; gerador injetável nos testes |
| title | trim, 1–200 caracteres |
| serviceId | Serviço existente na mesma instância |
| severity | low, medium, high ou critical |
| status | open ou resolved |
| createdAt | ISO UTC; relógio injetável |
| resolvedAt | null se open; ISO UTC obrigatório se resolved |

Transições: inexistente → open; open → resolved; resolved → resolved idempotente, sem alterar resolvedAt. ID ausente gera IncidentNotFoundError. Chamadas distintas de abertura criam IDs distintos, mesmo com título igual. Estado se mantém entre operações na mesma instância, não após encerramento/reinicialização.

### StorePort

Contrato assíncrono, sem tipos Sequelize ou detalhes de Maps: consultar serviço/incidente, listar alertas, criar/resolver incidente e inserir/verificar lote de fixtures atomicamente. Atomicidade inicial significa validar o lote completo antes de publicar alterações, sem awaits intermediários que exponham estado parcial. No futuro, adaptador de banco usará transações para o mesmo contrato.

Services usam StorePort; CLI/tools não acessam Maps. Não criar porta de conexão, migrations ou tabela de versões nesta fase.

## Fixtures e seed

| Serviço id | Nome |
| --- | --- |
| api-gateway | API Gateway |
| auth | Authentication |
| payments | Payments |
| orders | Orders |
| notifications | Notifications |

Alertas com createdAt fixo `2026-01-01T00:00:00.000Z`:

| id | serviceId | description | severity | status |
| --- | --- | --- | --- | --- |
| alert-001 | api-gateway | Latência elevada no gateway | high | firing |
| alert-002 | payments | Falhas no processamento de pagamentos | critical | firing |
| alert-003 | auth | Taxa elevada de falhas de autenticação | medium | firing |
| alert-004 | orders | Fila de pedidos normalizada | high | resolved |
| alert-005 | notifications | Entrega de notificações recuperada | low | resolved |
| alert-006 | payments | Conectividade de pagamentos recuperada | medium | resolved |

Zero incidentes iniciais. Fixtures imutáveis na definição, com cópias profundas por store. SeedService valida tudo, verifica IDs conflitantes e insere somente faltantes. Mesmo ID com conteúdo divergente gera SEED_CONFLICT sem alterar o store. Repetição na mesma instância não duplica nem remove incidentes previamente criados.

Relatório: serviços/alertas inseridos e já existentes, total de incidentes, contagens firing/resolved e storage=in-memory com volatile=true. Em instância vazia: 5/6/0, com 3/3 alertas.

Script standalone cria store temporário, semeia, verifica e imprime relatório; ao terminar, os dados desaparecem. Arena invoca o mesmo inicializador em seus próprios stores, independentemente da execução anterior do script.

## Isolamento da arena

1. Para cada estratégia selecionada, criar um novo MemoryStore e semear com as mesmas fixtures.
2. Não compartilhar Maps, listas ou DTOs mutáveis entre stores.
3. Executar estratégias sequencialmente, cada uma operando apenas no próprio store por meio de OperationalService.
4. Ao concluir a arena, os stores deixam de estar disponíveis ao processo seguinte. Nova execução começa do seed novamente.

Não usar contextId como argumento de tool, singleton ou snapshot persistente. Identificador de run pode existir nos resultados transitórios, sem representar contexto de banco.

## Entidades de execução

### ReasoningResult e TraceEvent

Ver [contratos](contracts/reasoning-and-cli.md). São transitórios: resposta, status, sequência pública de eventos e métricas. Budget, coletor e relógio são próprios de cada run; não compartilhar entre execuções da mesma instância de estratégia.

### PlanState

- input validado.
- remainingSteps: lista de strings não vazias.
- completedSteps: lista ordenada de step/result públicos.
- executedSteps: inteiro cumulativo de 0 a 8.
- answer: string ou null; status definido pelo finalizador.
- Referências ao budget/trace compartilhados pelos componentes do mesmo run.

Somente executor incrementa executedSteps após concluir um passo; replanner não reinicia contador. Primeiro validar estrutura e combinação steps/answer, sem restringir ainda a capacidade dinâmica. Lista vazia com answer válido conclui; após 8 passos, trabalho adicional estruturalmente válido encerra como step_limit, nunca nono executor. Antes de 8, lista maior que 8 − executedSteps gera failed/MODEL_OUTPUT_INVALID, sem truncamento. Saída malformada ou combinação inválida também gera failed/MODEL_OUTPUT_INVALID.

Após o oitavo passo, revisão terminal só ocorre se há budget; sem orçamento, retornar iteration_limit antes do envio, sem presumir conclusão. Resposta terminal válida recebida na última chamada permitida continua completed; esgotar o budget não substitui resultado recebido. Plano inicial vazio produz término local sem ações.

### Cancelamento e timeout

Cada execução pode receber AbortSignal explícito nas dependências. Cancelamento observado enquanto ativa encerra como cancelled/EXECUTION_CANCELLED, bloqueia novas chamadas/tools ainda não iniciadas e preserva efeitos conhecidos sem rollback. Ferramenta já em execução conclui naturalmente e registra sua observation; o sinal bloqueia somente trabalho não iniciado. Timeout interno por request é distinto: failed/MODEL_TIMEOUT após 60s, tentativa enviada contada, sem retry. Cancelamento explícito ativo tem precedência sobre timeout. Na arena, qualquer cancelamento explícito da comparação (Ctrl+C ou sinal injetado) encerra com exit 130 e não inicia estratégias restantes; segundo Ctrl+C força saída imediata; timeout/falha isolada permite seguir.

## Validação

Zod na CLI, argumentos de tools, configuração selecionada do modelo e saídas estruturadas. OperationalService verifica referências e transições; MemoryStore mantém invariantes do contrato sem alterações parciais. Não expor credenciais, SDK bruto ou raciocínio privado no trace.

## Fase posterior: PostgreSQL/Sequelize

Fora do aceite atual. Preservar entidades lógicas e StorePort; adicionar SequelizeStore com constraints, transações, migrações e testes de paridade. Definir nessa fase conexão e isolamento persistente da arena, sem fixar tabelas extras agora. MemoryStore será removido da composição runtime e dedicado aos mocks. Dados voláteis não serão transferidos automaticamente; seed lógico poderá inicializar o banco. Falha de banco não poderá ativar fallback em memória.
