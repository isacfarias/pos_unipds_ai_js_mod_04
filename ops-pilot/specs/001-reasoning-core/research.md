# Research — Núcleo de raciocínio

Data: 2026-12-12. Revisão substitui a decisão anterior de banco obrigatório na primeira entrega. Pesquisa baseada nos arquivos do projeto e dependências locais, sem subagentes, leitura de segredos ou chamadas externas.

## 1. Armazenamento em duas fases

**Decision**: MemoryStore é o adaptador de runtime inicial. PostgreSQL/Sequelize assumirá posteriormente; só então MemoryStore ficará dedicado aos mocks. Não criar migrações, contexts persistentes ou instalar pg agora.

**Rationale**: Nova orientação explícita do usuário altera o esclarecimento anterior. Iniciar sem banco reduz dependências externas e permite validar raciocínio, ferramentas e arena. Manter StorePort assíncrono preserva regras/contratos para troca posterior.

**Alternatives considered**: Banco desde já contraria a revisão; dois adaptadores completos agora antecipam escopo. Memória apenas em testing seria incorreto enquanto ela serve o runtime.

## 2. Ciclo de vida e isolamento

**Decision**: Instâncias privadas de MemoryStore, com Maps e cópias defensivas. Arena cria uma nova instância semeada por estratégia e por run, sem singleton global.

**Rationale**: Evita contaminação entre estratégias e permite testes de estado previsíveis. Dados sobrevivem somente enquanto a instância/processo existe. Mesmo input não implica mesma resposta de LLM, mas mesmos dados iniciais são garantidos.

**Alternatives considered**: Store compartilhado contaminaria comparações; salvar JSON/dados no disco introduziria persistência não solicitada. Contextos PostgreSQL do desenho anterior são desnecessários nesta fase.

## 3. Seed compartilhado

**Decision**: Fixtures estáveis e SeedService comum à arena e ao script standalone. Validar lote inteiro e conflitos antes de gravar; inserir somente faltantes, sem sobrescrever nem excluir. Seed idempotente na mesma instância, com IDs/clock controláveis.

**Rationale**: Script separado não prepara memória para outro processo. Ele cria/valida uma instância temporária e imprime contagens e volatilidade; a arena inicializa seus próprios stores. Repetição na mesma instância não duplica dados nem apaga incidentes; nova instância começa limpa.

**Alternatives considered**: Exigir npm run seed antes da arena daria falsa promessa de estado compartilhado; fixture singleton mutável contaminaria testes; seed que reseta tudo seria destrutivo para a sessão.

## 4. Runtime e dependências

**Decision**: Node 22 LTS ESM/NodeNext strict como alvo; alinhar @types/node ao major 22 durante implementação, sem mudar runtime alvo para 24 silenciosamente.

**Rationale**: Ambiente observado Node 24.19.0, tipos instalados 24.19.5 e alvo constitucional 22. TypeScript 7.0.2/tsx 4.23.15 já instalados. Validação no runtime alvo continua necessária.

**Alternatives considered**: Usar tipos mais recentes pode permitir APIs ausentes no alvo; alterar stack agora não faz parte do pedido.

## 5. ReAct pré-construído

**Decision**: Usar createAgent do pacote langchain (API atual), encapsulado em react.ts e no executor de plan-and-execute.ts.

**Rationale**: createReactAgent de @langchain/langgraph/prebuilt foi marcado deprecated; createAgent do pacote langchain é a substituição oficial. A migração exigiu cuidado extra na instrumentação: bindTools do ChatOpenAI clona o modelo via withConfig, então instrumentModel reenvolve bindTools, _streamResponseChunks e usa guarda de idempotência. responseFormat cria chamada final adicional; não utilizá-lo em ReAct nesta feature.

**Alternatives considered**: createReactAgent deprecated descartado por solicitação de migração; implementar ReAct manualmente contraria o requisito.

## 6. Orçamento e transporte

**Decision**: BudgetController por run, reserva síncrona antes de cada request de modelo no transporte central. Retries zero em SDK/LangChain/grafo; falha enviada conta e N+1 é bloqueada antes do envio. Guardas nos nós e recursionLimit são proteções adicionais, não contagem principal.

**Rationale**: Nós/wrappers não equivalem a chamadas externas; planner, executor, structured output e replanner devem compartilhar orçamento. Arquivo local @langchain/openai/dist/chat_models/base.js mostra montagem do clientConfig e maxRetries zero no SDK; desativar também caller retries. Callback não é barreira exclusiva de segurança.

**Alternatives considered**: Contar apenas execução de nós ignora chamadas internas; depender de callback que não propaga exceção pode ultrapassar limite; retries ocultos distorcem métricas. Fake transport deve verificar o mesmo comportamento sem rede.

## 7. OpenRouter e planejamento estruturado

**Decision**: ChatOpenAI Chat Completions, configuration.baseURL https://openrouter.ai/api/v1, temperatura 0, timeout 60s, process.env selecionado e validado. Planner/replanner usam structured output por function calling e Zod, sem reparo oculto.

**Rationale**: Tipos locais de @langchain/openai/dist/chat_models/base.d.ts expõem withStructuredOutput. Suporte depende do modelo configurado; falha deve ser explícita. Sem ler `.env` diretamente ou expor apiKey. Temperatura zero não garante determinismo.

**Alternatives considered**: Plano textual sem schema é frágil; fallback para outro modelo ou chamada extra silenciosa modifica custo/comportamento. Testes devem usar modelo simulado, não credenciais reais.

## 8. Trace e ferramentas

**Decision**: Coletor por run normaliza mensagens públicas e action/observation correlacionadas; deduplicação por ID/fase, tools serializadas e finalizador único para answer. Não registrar reasoning privado.

**Rationale**: Declarações locais de react_agent_executor.d.ts mostram distribuição potencialmente paralela de tools. Solicitar parallel_tool_calls false não substitui fila/concorrência 1 na execução local. Formatter deve ordenar chaves JSON e usar seq, sem timestamps variáveis.

**Alternatives considered**: Callbacks brutos duplicam eventos; relógio de parede dificulta testes; expor pensamento privado não é necessário para rastrear ações operacionais.

## 9. PostgreSQL futuro e testes

**Decision**: Preservar PostgreSQL/Sequelize como destino, sem integrá-lo nesta fase. Ao adotar, adicionar pg compatível, migrações e testes de contrato compartilhados; MemoryStore sai da composição normal e permanece para mocks.

**Rationale**: node_modules/sequelize/lib/dialects/postgres/connection-manager.js:15 carrega pg; postgres não substitui esse driver. Hoje, todos os testes podem ser offline e seed não precisa de credencial alguma. Não adicionar configuração DATABASE_URL ou testes skipped de banco antes da feature persistente.

**Alternatives considered**: Construir adaptador futuro agora aumentaria escopo; fallback automático de banco para memória esconderia perda de dados quando a persistência for introduzida.

## 10. Ajustes aprovados após análise

**Decision**: Formalizar na constituição MemoryStore inicial por StorePort, PostgreSQL/Sequelize posterior e Express quando houver HTTP. Definir classificação de término em duas etapas: estrutura/combinação da resposta antes da capacidade dinâmica; conclusão válida, step_limit após 8 ou MODEL_OUTPUT_INVALID antes de 8 conforme contrato. Uma resposta terminal válida na última chamada continua válida; sem budget para revisar o oitavo passo, iteration_limit antes do envio.

**Rationale**: Resolve C1 e I1 sem reinterpretar a constituição nem permitir que max(remainingSteps)=0 transforme trabalho adicional válido em erro genérico de parsing. Limite impede novo envio, não invalida resposta já obtida.

**Alternatives considered**: Aplicar limite dinâmico diretamente no parser inicial perderia a distinção de step_limit. Presumir conclusão após oito passos ou fazer revisão fora do orçamento viola o contrato.

**Decision**: AbortSignal opcional nas dependências de run, cancelamento explícito distinto de timeout interno de 60s. Primeiro Ctrl+C cancela toda a arena com exit 130 e bloqueia ferramentas/estratégias não iniciadas; request é abortado quando suportado, sem rollback das ações concluídas. Timeout resulta em failed/MODEL_TIMEOUT, conta a tentativa e não faz retry; a próxima estratégia pode continuar. Cancelamento explícito durante execução ativa tem precedência sobre timeout.

**Rationale**: Resolve U1: cancelled é intenção do chamador, não sinônimo de AbortError ou indisponibilidade do provedor. Testes usam sinais/relógio/transporte fake, sem rede ou espera real de 60s.

**Alternatives considered**: Tratar todo abort como cancelled mistura falhas e cancelamento do usuário; seguir a arena após Ctrl+C contraria intenção explícita; desfazer mutações concluídas não faz parte do contrato.

**Decision (refinamento pós-remediação)**: Qualquer cancelamento explícito que encerre a comparação retorna exit 130 — Ctrl+C ou AbortSignal injetado já abortado — dominando o agregado mesmo com falha anterior; segundo Ctrl+C força saída imediata. Ferramenta em voo conclui naturalmente e registra sua observation; o sinal bloqueia somente trabalho não iniciado, preservando a correlação action/observation.

**Rationale**: Fecha as lacunas U2/U3 da segunda análise: cancelled sem Ctrl+C tinha exit indefinido e a semântica de tool em andamento não estava fixada. Abortar tools in-memory em voo quebraria a invariante de pareamento sem benefício real.

## Riscos e mitigação

- Volatilidade pode surpreender: CLI/seed informam que dados são perdidos ao encerrar; arena semeia automaticamente.
- Cópias superficiais contaminam fixtures: testes de mutação de DTOs e instâncias independentes.
- MemoryStore e futuro SequelizeStore podem divergir: contrato assíncrono explícito e suíte compartilhável, sem antecipar implementação de banco.
- ReAct deprecated e modelo variável: encapsulamento, testes controlados e smoke test remoto somente autorizado.
- Node 22 ainda não validado nesta pesquisa: exigir execução na implementação.
- Audit anterior apontou uuid transitivo de Sequelize; não aplicar force fix/downgrade silencioso. Dependências instaladas ficam preservadas nesta revisão documental.
