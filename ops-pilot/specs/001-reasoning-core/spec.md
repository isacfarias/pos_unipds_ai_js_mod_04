# Feature Specification: Núcleo de raciocínio do OpsPilot

**Feature Branch**: Não criada nesta etapa; identificação da feature: `001-reasoning-core`.

**Created**: 2026-12-12

**Status**: Draft — armazenamento revisado durante o planejamento.

**Input**: Contrato comum, ReAct e Plan-and-execute, ferramentas de alertas/incidentes, traces tipados, métricas, limites, arena e seed. Decisão mais recente do usuário substitui o esclarecimento anterior: a versão inicial usa in-memory em runtime; PostgreSQL/Sequelize será o banco principal posteriormente, quando memória ficará dedicada aos mocks.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Consultar alertas e gerenciar incidentes (Priority: P1)

Como plantonista, quero consultar alertas e abrir ou resolver incidentes no assistente, acompanhando ações e resultados durante a sessão.

**Why this priority**: Entrega o fluxo operacional básico sem depender inicialmente de banco externo.

**Independent Test**: Inicializar um store em memória com fixtures e verificar filtros e transições, sem rede.

**Acceptance Scenarios**:

1. **Given** cinco serviços e seis alertas, três firing e três resolved, **When** consulto cada status, **Then** recebo exatamente os três alertas correspondentes.
2. **Given** um serviço existente, **When** abro um incidente válido, **Then** recebo um identificador e o incidente fica aberto no store da sessão.
3. **Given** um incidente aberto, **When** resolvo e consulto na mesma instância, **Then** ele está resolvido.
4. **Given** argumentos inválidos ou incidente inexistente, **When** executo a ferramenta, **Then** recebo erro de domínio sem alteração parcial.
5. **Given** uma instância modificada, **When** inicio uma nova instância com o seed, **Then** recebo somente o estado inicial, sem incidentes da instância anterior.

### User Story 2 - Executar estratégias com limites e rastreabilidade (Priority: P1)

Como plantonista, quero escolher entre ações iterativas e planejamento com revisão, recebendo resposta, histórico público e métricas.

**Why this priority**: Permite comparar abordagens sem execução ilimitada.

**Independent Test**: Usar modelo simulado e ferramentas locais para validar sequências, limites e término sem rede.

**Acceptance Scenarios**:

1. **Given** um modelo que solicita ferramenta e depois responde, **When** executo ReAct, **Then** obtenho action, observation e answer em ordem e contagem exata das chamadas.
2. **Given** um plano com vários passos, **When** executo Plan-and-execute, **Then** executo um passo de cada vez e reviso o restante após cada passo.
3. **Given** uma lista revisada vazia, **When** verifico o restante, **Then** encerro com resposta final.
4. **Given** orçamento N, **When** outra chamada excederia N, **Then** não a envio e preservo histórico, métricas e motivo de término.
5. **Given** oito passos já executados e uma revisão estruturalmente válida com trabalho adicional, **When** classifico o resultado, **Then** retorno step_limit sem iniciar nono passo; sem orçamento para a revisão, retorno iteration_limit antes do envio.
6. **Given** resposta terminal válida na última chamada permitida, **When** finalizo, **Then** retorno completed sem substituí-lo por iteration_limit.
7. **Given** saída do replanner com estrutura ou combinação inválida, **When** valido, **Then** retorno failed/MODEL_OUTPUT_INVALID antes de aplicar a capacidade restante.
8. **Given** requisição que ultrapassa 60 segundos, **When** expira o timeout sem cancelamento explícito, **Then** retorno failed/MODEL_TIMEOUT, conto a tentativa e não faço retry.

### User Story 3 - Comparar estratégias na arena (Priority: P2)

Como desenvolvedor, quero comparar estratégias sobre a mesma entrada e o mesmo estado inicial, sem compartilhar mutações.

**Why this priority**: Viabiliza inspeção e comparação sem interface HTTP ou banco.

**Independent Test**: Rodar estratégias simuladas com cópias independentes de fixtures, verificando flags, limites e saída.

**Acceptance Scenarios**:

1. **Given** duas estratégias selecionadas, **When** inicio a arena, **Then** ambas recebem a mesma entrada e stores em memória independentes com os mesmos dados iniciais.
2. **Given** estratégia desconhecida ou limite inválido, **When** valido a CLI, **Then** rejeito antes de chamar o modelo.
3. **Given** eventos e métricas fixos, **When** formato repetidamente, **Then** a saída é idêntica.
4. **Given** falha, timeout ou limite em uma estratégia, **When** há outra selecionada e não há cancelamento explícito, **Then** identifico o término e executo a outra com estado isolado.
5. **Given** comparação em andamento, **When** pressiono Ctrl+C, **Then** cancelo a execução ativa, não inicio estratégias restantes, preservo resultados disponíveis e saio com código 130, sem desfazer ações concluídas.

### User Story 4 - Preparar dados de demonstração (Priority: P2)

Como desenvolvedor, quero um inicializador comum e um script de seed que comprovem os dados da demonstração sem banco externo.

**Why this priority**: Garante sessões reproduzíveis e prepara a troca futura de adaptador.

**Independent Test**: Semear uma instância em memória duas vezes e conferir quantidades; iniciar outra instância e verificar independência.

**Acceptance Scenarios**:

1. **Given** store vazio, **When** aplico o seed, **Then** há cinco serviços, seis alertas variados (três firing e três resolved) e zero incidentes.
2. **Given** a mesma instância já semeada, **When** reaplico, **Then** não duplico registros nem apago incidentes existentes.
3. **Given** script de seed executado, **When** ele termina, **Then** informa contagens e deixa explícito que os dados eram voláteis e não serão disponibilizados a outro processo.
4. **Given** uma nova execução da arena, **When** inicia, **Then** aplica o mesmo inicializador em cada store independente antes de executar estratégias.

### Edge Cases

- Input vazio, status desconhecido, título em branco, serviço inexistente e severidade inválida são rejeitados na borda.
- Resolver novamente incidente resolvido é idempotente; ID inexistente gera erro de domínio.
- Lista de alertas vazia é válida e não abre incidentes automaticamente.
- Falhas e timeouts preservam eventos já observados e métricas; não expõem segredos.
- Múltiplas ferramentas geram ações e observações individuais, correlacionadas e serializadas.
- Plano inicial acima de oito passos é rejeitado; replanejamento não reinicia o contador cumulativo.
- Orçamento esgotado não dispara chamada extra para redigir resposta final.
- Trace completo é histórico público operacional, nunca raciocínio privado do provedor.
- Encerrar o processo perde os dados; não existe persistência em disco, banco, arquivo JSON ou sincronização entre processos nesta entrega.
- Reaplicar seed com fixture conflitante falha sem sobrescrever dados ou aplicar alterações parciais.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Toda estratégia DEVE ter nome único e entrada comum, retornando resposta, trace ordenado e métricas, inclusive em encerramento por limite.
- **FR-002**: Trace DEVE suportar thought, action, observation, plan, critique e answer; action registra tool e args validados, e observation se correlaciona à chamada.
- **FR-003**: Métricas DEVEM informar llmCalls inteiro não negativo e latencyMs não negativa. Tentativas enviadas que falham também contam; planner, executor e replanner compartilham o orçamento.
- **FR-004**: Configuração do modelo DEVE ser centralizada, rejeitar ausência de chave/modelo sem expor segredos e não ler `.env` diretamente.
- **FR-005**: list_alerts DEVE filtrar por firing ou resolved sem modificar dados.
- **FR-006**: open_incident DEVE validar título, serviço existente e severidade, gerando ID e armazenando estado aberto na instância atual.
- **FR-007**: resolve_incident DEVE atualizar incidente existente e ser idempotente quando já resolvido.
- **FR-008**: A entrega inicial DEVE usar store in-memory tanto na execução normal quanto em testes, acessível por StorePort. PostgreSQL/Sequelize fica para fase posterior; após essa troca, in-memory será dedicado a mocks, sem fallback silencioso de banco para memória.
- **FR-009**: Seed DEVE usar inicializador comum, idempotente e não destrutivo por instância, com cinco serviços e seis alertas variados (três de cada status). A implementação DEVE criar e executar seu script ao final, relatar contagens e volatilidade; a arena DEVE semear seus próprios stores ao iniciar.
- **FR-010**: ReAct DEVE alternar decisões e ferramentas até responder ou atingir orçamento, registrando eventos públicos observáveis.
- **FR-011**: Plan-and-execute DEVE produzir lista estruturada, executar um passo por vez e revisar o restante após cada passo, encerrando quando vazio e nunca executando mais de oito passos cumulativos.
- **FR-012**: Estratégias DEVEM respeitar orçamento positivo de chamadas ao modelo; nenhuma tentativa é enviada após esgotar o limite, incluindo chamadas internas.
- **FR-013**: Arena DEVE executar uma ou mais estratégias com entrada comum e limite configurável, mostrando identificação, resposta, trace e métricas, com store independente por estratégia.
- **FR-014**: Entrada externa DEVE ser validada na borda; erros previsíveis usam classes próprias e são traduzidos na CLI sem segredos.
- **FR-015**: Testes de store e trace DEVEM ser determinísticos e sem rede, credenciais ou banco; limites e transições DEVEM ser testáveis com modelos simulados.
- **FR-016**: Implementação DEVE manter npm run typecheck e npm test verdes e respeitar Controller → Service → Model, sem acesso da CLI diretamente ao store.
- **FR-017**: Término DEVE distinguir resposta inválida (failed/MODEL_OUTPUT_INVALID), conclusão válida (completed), trabalho adicional estruturalmente válido após oito passos (step_limit) e impossibilidade de enviar a próxima chamada por orçamento (iteration_limit). Validar estrutura antes de capacidade; resposta terminal válida na última chamada permitida DEVE ser aceita. Sem orçamento para revisão após o oitavo passo, retornar iteration_limit, sem presumir conclusão ou chamar novamente.
- **FR-018**: Execução DEVE aceitar sinal opcional de cancelamento nas dependências, preservando run(input). Primeiro Ctrl+C na CLI DEVE cancelar a comparação inteira, propagar cancelamento ao request quando suportado, bloquear novas chamadas/tools não iniciadas e impedir estratégias restantes, preservando trace/métricas disponíveis. Ferramenta já em execução DEVE concluir naturalmente e registrar sua observation; o sinal bloqueia somente trabalho ainda não iniciado. Não desfazer ações concluídas; cancelamento explícito observado durante execução ativa tem precedência sobre timeout e demais decisões de término. Qualquer encerramento da comparação por cancelamento explícito — Ctrl+C ou AbortSignal injetado já abortado — DEVE retornar exit 130, que domina o agregado mesmo com falha anterior. Segundo Ctrl+C força saída imediata com 130, sem finalização elegante.
- **FR-019**: Cada requisição ao modelo DEVE ter timeout de 60 segundos. Timeout DEVE produzir failed com MODEL_TIMEOUT, contar a tentativa enviada e não realizar retry nem chamada de finalização. Diferentemente de cancelamento explícito da comparação, timeout de uma estratégia não impede a seguinte. CLI retorna exit 1 para falha/timeout/limite, 2 para uso/configuração inválidos e 0 para conclusão de todas as estratégias ou help.

### Key Entities *(include if feature involves data)*

- **Serviço**: ID estável e nome único; referenciado por alertas/incidentes.
- **Alerta**: ID, serviço, descrição, severidade e status firing/resolved.
- **Incidente**: ID, título, serviço, severidade, estado open/resolved e horários.
- **Execução**: Input, estratégia, orçamento, resposta, trace e métricas; store próprio por comparação.
- **Evento**: Tipo e sequência; argumentos/resultados públicos e correlação de ferramentas.
- **Plano**: Passos pendentes, resultados anteriores e contador cumulativo.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Cada sessão nova apresenta exatamente cinco serviços e seis alertas, três ativos e três resolvidos, sem duplicar dados ao reaplicar preparação na mesma sessão.
- **SC-002**: Nos cenários controlados, 100% das ações executadas constam em ordem com argumentos e resultados correlacionados.
- **SC-003**: Nenhuma execução envia mais de N chamadas nem executa mais de oito passos de plano.
- **SC-004**: Toda estratégia iniciada exibe resposta ou motivo de término, trace, chamadas e duração, sem afetar os dados iniciais das demais; estratégias não iniciadas por cancelamento são identificadas como tal, sem resultados inventados.
- **SC-005**: Mesmo histórico gera formatação idêntica; todos os testes de store/trace e a preparação dos dados funcionam sem acesso externo.
- **SC-006**: Mutações permanecem disponíveis durante a vida da mesma instância e não aparecem em instâncias novas; saídas identificam armazenamento volátil sem prometer persistência entre processos.

## Assumptions

- Decisão vigente substitui a anterior: memória é o armazenamento runtime inicial e será dedicada aos mocks somente depois da adoção de PostgreSQL/Sequelize.
- Esta feature entrega somente a fase in-memory. Migrações, driver pg, conexão de banco, integração PostgreSQL e migração de dados existentes ficam fora da entrega inicial. Não existe migração automática de dados voláteis.
- O destino PostgreSQL/Sequelize da stack constitucional permanece; apenas a ordem de entrega mudou por solicitação explícita do usuário.
- Sem HTTP, autenticação, ingestão real de alertas, produção ou implantação nesta feature.
- Restrições técnicas solicitadas: ReasoningStrategy com name/run(input); fábrica em src/agents/model.ts usando OPENROUTER_API_KEY/OPENROUTER_MODEL e OpenRouter, temperatura zero; tools Zod em src/agents/tools.ts; ReAct pré-construído do LangGraph em src/agents/react.ts; grafo em src/agents/plan-and-execute.ts; arena em src/arena.ts.
- Ferramentas: list_alerts(status), open_incident(title, service, severity), resolve_incident(id). `too` é interpretado como tool e `||Calls` como llmCalls.
- --max-interations é alias da flag canônica --max-iterations; --strategies recebe react e/ou plan-and-execute por vírgula, padrão ambas; input é argumento textual.
- Interação significa tentativa de chamada ao modelo; padrão 16. Limite de oito passos é independente.
- Severidades: low, medium, high e critical; referência de serviço por ID estável.
- Cada estratégia recebe cópia profunda das mesmas fixtures, nunca singleton global compartilhado.
- Script de seed apenas cria, semeia e verifica uma instância temporária; sua execução não prepara dados para outro processo. Arena usa o mesmo inicializador para seus próprios stores.
- Nesta etapa somente documentos são revisados. Código, testes e execução do seed pertencem a /speckit.implement.
