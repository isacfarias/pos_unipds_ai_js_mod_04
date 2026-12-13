# Contracts — Estratégias, ferramentas e CLI

Desenho da fase inicial in-memory, não implementação. PostgreSQL/Sequelize será adotado posteriormente; memória ficará então dedicada aos mocks. Sem interface HTTP nesta feature.

## 1. ReasoningStrategy

- name: react ou plan-and-execute.
- run(input: string) → Promise de ReasoningResult.
- Input trim de 1–10000 caracteres; opções/dependências entram na construção, incluindo `AbortSignal` opcional da execução, sem alterar `run(input)`.
- Cada run cria budget e trace próprios. Arena fornece ferramentas vinculadas a store independente, sem singleton compartilhado.
- Sinal explícito já abortado impede novas chamadas e ferramentas; sinal durante a execução é propagado ao transporte e à fila de ferramentas. Timeout por requisição usa sinal interno distinto, sem abortar o sinal explícito da arena.

| Campo de ReasoningResult | Contrato |
| --- | --- |
| answer | String não vazia, resposta ou resumo factual local do encerramento |
| trace | Eventos ordenados por seq, com exatamente um answer terminal |
| metrics.llmCalls | Inteiro ≥0; tentativas enviadas ao modelo, inclusive falhas |
| metrics.latencyMs | Número finito ≥0, duração monotônica de run incluindo tools |
| status | completed, iteration_limit, step_limit, failed ou cancelled |
| error | Opcional code/message sanitizados; obrigatório se failed |

Falhas previsíveis após início de run viram resultado terminal; erros de uso/configuração anteriores são traduzidos no controller, sem chamada externa. Latência não inclui seed/setup da arena.

maxIterations é inteiro positivo, padrão 16. Cada envio reserva uma unidade sincronamente no transporte central. Tentativa bloqueada não conta; tentativa enviada que falha conta. Planner/executor/subagentes/replanner compartilham o mesmo budget. Retries desabilitados; finalização em erro/limite não chama o modelo novamente. Limite adicional independente: oito passos cumulativos do executor.

## 2. TraceEvent

Todos têm seq crescente a partir de 1 e type, sem timestamp obrigatório.

| type | Conteúdo |
| --- | --- |
| thought | content público intermediário do modelo, nunca reasoning privado |
| action | toolCallId, tool permitido e args validados |
| observation | toolCallId, tool, outcome success/error e result JSON sanitizado |
| plan | steps pendentes, até capacidade restante |
| critique | content público/factual e remainingSteps revisados |
| answer | content final e status igual ao resultado |

Action é emitida após validação e antes da execução; observation corresponde ao resultado/erro. Tool inválida/desconhecida gera observation de erro sem action executada, omitindo argumentos brutos. Em encerramentos controlados cada action tem uma observation; crash do processo não garante isso. Serializar múltiplas tools, correlacionar por toolCallId e deduplicar por ID/fase de mensagem.

Critique pode descrever localmente a revisão de uma lista estruturada, identificada como resumo factual e não pensamento do modelo. Não solicitar nem incluir campos privados de reasoning. Somente finalizador adiciona answer.

Formatter puro usa seq/type e JSON com chaves ordenadas recursivamente, mantendo ordem dos arrays. Sem timestamps variáveis, cores ANSI, stack ou IDs aleatórios gerados pelo formatter. Mesmos eventos/métricas fixos geram texto idêntico.

## 3. StorePort e ferramentas

StorePort assíncrono, sem referência a Maps ou Sequelize. MemoryStore é runtime inicial, com cópias defensivas de inputs/outputs e ciclo de vida restrito à instância. Services verificam domínio; tools validam com Zod strict e chamam OperationalService.

Não há contextId ou argumento de seleção de store nas ferramentas. Cada conjunto de tools é vinculado a uma única instância na composição.

### list_alerts

Input: objeto status, firing ou resolved.

Output: objeto alerts com lista de AlertDTO ordenada por id. AlertDTO: id, service (ID), description, severity e status. Lista vazia é válida; sem mutação.

### open_incident

Input: title string trim de 1–200 caracteres; service ID/slug existente de 1–64 caracteres; severity low, medium, high ou critical.

Output: objeto incident com IncidentDTO em status open e resolvedAt null. Cada chamada válida cria ID distinto. Estado disponível apenas no store da sessão.

### resolve_incident

Input: id UUID válido.

Output: objeto incident com IncidentDTO resolved. Se já resolvido, não alterar resolvedAt. ID ausente gera erro; não alterar alertas.

IncidentDTO: id, title, service, severity, status open/resolved, createdAt ISO UTC e resolvedAt ISO UTC ou null. Relógio e gerador de IDs injetáveis para testes.

Erros públicos: VALIDATION_ERROR, SERVICE_NOT_FOUND, INCIDENT_NOT_FOUND e STORE_ERROR. Sem objetos internos ou stack; falha fatal encerra como failed. Não repetir mutações automaticamente.

## 4. Planejamento estruturado

Planner: objeto steps com lista de strings trim não vazias, até 8. Lista vazia encerra localmente com resposta de ausência de ações. Plano maior/itens inválidos geram MODEL_OUTPUT_INVALID sem truncar silenciosamente.

Replanner: objeto steps e answer string ou null.

- Validar primeiro com Zod a estrutura básica: steps como array de strings trim não vazias e answer como string ou null. Não aplicar o limite dinâmico de capacidade nessa primeira etapa.
- Steps não vazio exige answer null; steps vazio exige answer público não vazio. Tipos incorretos, campos ausentes ou combinação inválida geram failed com MODEL_OUTPUT_INVALID.
- Após estrutura/combinação válidas, steps vazio encerra como completed. Se executedSteps = 8 e ainda houver steps, encerrar como step_limit antes da validação dinâmica, sem nono executor.
- Antes de 8 passos, steps não vazio deve ter tamanho ≤8 − executedSteps; exceder essa capacidade gera failed com MODEL_OUTPUT_INVALID, sem truncamento silencioso.
- Recebe input, resultados públicos dos passos concluídos e pendências anteriores.
- Executor trabalha somente no primeiro passo; pode realizar várias chamadas/tools dentro do orçamento global. Ao concluir, incrementa executedSteps uma vez.
- Após o oitavo passo, permitir uma revisão terminal somente se ainda houver orçamento. Sem orçamento para revisá-lo, retornar iteration_limit, sem presumir conclusão nem enviar outra chamada.
- Não reparar saídas por request implícito. Finalização local em erro/limite preserva trace/métricas.

### Precedência dos estados terminais

1. Cancelamento explícito observado durante execução ativa: cancelled; impedir novos requests e tools ainda não iniciadas.
2. Resposta recebida com estrutura/combinação inválida: failed com MODEL_OUTPUT_INVALID.
3. Resposta terminal válida recebida, incluindo replanner com lista vazia e answer válido: completed, mesmo que essa tenha sido a última chamada permitida.
4. Replanner estruturalmente válido com trabalho adicional após 8 passos: step_limit, inclusive quando a revisão consumiu a última chamada permitida.
5. Quando for necessária uma próxima chamada sem orçamento disponível: iteration_limit antes do envio. Não substituir um resultado terminal já obtido por esgotamento de orçamento.

A verificação de orçamento acontece antes de cada envio; o esgotamento posterior não impede validar/classificar uma resposta já recebida. Timeout e falha de transporte não são respostas estruturadas inválidas.

### Cancelamento explícito e timeout

- `AbortSignal` opcional nas dependências da execução preserva run(input). A CLI captura o primeiro Ctrl+C (SIGINT), aborta a comparação inteira e não inicia estratégias restantes.
- Propagar cancelamento à requisição em andamento quando suportado, bloquear novas chamadas e ferramentas enfileiradas ainda não iniciadas e finalizar localmente como cancelled com EXECUTION_CANCELLED, trace e métricas disponíveis.
- Ferramenta já em execução conclui naturalmente e sua observation é registrada com o desfecho efetivamente conhecido; o sinal bloqueia somente trabalho ainda não iniciado, preservando a correlação action/observation.
- Não desfazer ferramentas já concluídas. Cancelamento não oferece rollback nem altera resultado já finalizado; observações refletem efeitos efetivamente conhecidos.
- Timeout de 60 segundos por requisição resulta em failed com MODEL_TIMEOUT. Tentativa enviada conta em llmCalls; não há retry nem request para redigir falha. Timeout de uma estratégia não é cancelamento explícito da comparação e não impede executar a seguinte.
- Se cancelamento explícito for observado enquanto a execução ainda está ativa, ele tem precedência sobre o timeout; distinguir a origem dos sinais no transporte, sem mapear todo AbortError para cancelled.

## 5. CLI da arena

```text
npm run arena -- "Liste alertas firing" --strategies react,plan-and-execute --max-iterations 16
```

| Entrada | Regra |
| --- | --- |
| Posicional | Uma string input; aspas para espaços |
| --strategies | react e/ou plan-and-execute por vírgula; padrão ambas |
| --max-iterations | Inteiro decimal positivo seguro; padrão 16 |
| --max-interations | Alias literal solicitado, mesmo significado |
| --help | Uso sem configurar/conectar modelo |

Remover espaços nos nomes; rejeitar vazios, desconhecidos, duplicados, flags desconhecidas e limites inválidos. Duas flags de limite com valores iguais são aceitas; diferentes são erro. Repetição da mesma opção é inválida.

Arena cria e semeia stores novos por estratégia ao iniciar, com as mesmas fixtures e sem compartilhar mutações. Não depende de seed standalone executado antes. Rodar sequencialmente; falha, timeout ou limite em uma não impede outras, mas cancelamento explícito encerra toda a comparação e não inicia as restantes. Header informa storage=in-memory, volatile=true e perda de dados ao encerrar. Saída por estratégia executada: nome, status, answer, trace, llmCalls e latencyMs; sinalizar quais estratégias não iniciaram por cancelamento, sem inventar resultados; nenhum contexto de banco.

Exit codes: 0 todas completed; 1 falha, timeout ou limite; 2 uso/configuração inválidos antes de chamada remota; 130 comparação encerrada por cancelamento explícito — seja Ctrl+C na CLI, seja AbortSignal injetado já abortado. Help retorna 0. Cancelamento domina o agregado: comparação cancelada retorna 130 mesmo que uma estratégia anterior tenha falhado. Segundo Ctrl+C força saída imediata com 130, sem aguardar finalização elegante nem emitir mais saída. Fora da CLI, cancelamento programático produz status cancelled sem impor convenção de exit code a outros consumidores.

## 6. Seed inicial

Comando a adicionar na implementação: npm run seed, usando tsx src/seed/run.ts. Não exige configuração OpenRouter, arquivo de ambiente ou banco.

O script cria store temporário, chama SeedController → SeedService → StorePort, valida e imprime contagens esperadas: 5 serviços, 6 alertas, 0 incidentes, 3 firing e 3 resolved, além de aviso de volatilidade. Repetição do inicializador na mesma instância não duplica nem apaga dados; conflito de fixture gera SEED_CONFLICT sem alteração parcial.

A arena usa o mesmo inicializador, não a memória do script. Ao encerrar qualquer processo, os dados desse processo desaparecem. A implementação deve executar o script de seed ao final e relatar resultado real, sem alegar que populou outro processo.

## 7. Configuração e evolução

Nesta fase apenas execução real de estratégias precisa de OPENROUTER_API_KEY e OPENROUTER_MODEL. --help, seed e testes não precisam de segredos. Configuração lazy de process.env selecionado, sem serializar ambiente completo; não ler `.env` diretamente nem exigir DATABASE_URL ou flag de banco.

Fábrica única ChatOpenAI com endpoint OpenRouter, temperatura 0, retries zero e timeout. Erros adicionais públicos: CONFIGURATION_ERROR, MODEL_UNAVAILABLE, MODEL_TIMEOUT, MODEL_OUTPUT_INVALID, ITERATION_LIMIT, STEP_LIMIT e EXECUTION_CANCELLED.

Fase posterior: nova revisão para SequelizeStore, pg, variáveis de banco, migrações e integração. Contratos de domínio e StorePort serão mantidos; MemoryStore sai do runtime e passa a mocks. Não migrar automaticamente dados voláteis nem usar memória como fallback de banco. Nenhum comando db:migrate, reset, drop ou configuração PostgreSQL é entregue nesta fase inicial.
