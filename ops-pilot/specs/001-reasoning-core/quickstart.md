# Quickstart de validação — Entrega inicial in-memory

Roteiro para depois da implementação. Este planejamento não cria código, não executa seed e não chama OpenRouter.

## Pré-requisitos

- Node.js 22 LTS e npm; validar nesse alvo mesmo se a máquina usar Node 24.
- Dependências do lockfile instaladas após a implementação.
- Nenhum banco, driver pg, migração ou configuração DATABASE_URL nesta fase.
- Apenas arena com modelo real exige OPENROUTER_API_KEY/MODEL provisionados com segurança e autorização para consumo da API.

Não ler `.env`, usar printenv ou imprimir segredos para conferir configuração. Código seleciona/valida process.env de forma lazy; scripts existentes usam carregamento nativo opcional, sem dotenv.

## 1. Verificações offline

```bash
npm run typecheck
npm test
```

Esperado: testes de MemoryStore, domínio, seed, trace, budget, estratégias e CLI passam sem banco, rede ou credenciais. Configuração real não roda em imports dos módulos testados.

Para validar sem carregar arquivo de ambiente:

```bash
node --import tsx --test "src/**/*.test.ts"
```

Casos necessários: filtros 3/3; abrir/resolver; resolução repetida; referências inexistentes; seed repetido na mesma instância; conflito sem mutação parcial; cópias defensivas; stores independentes; orçamento compartilhado; oito passos; saída determinística com relógio/IDs fixos.

## 2. Script de seed offline

Comando proposto, disponível após implementação:

```bash
npm run seed
npm run seed
```

Cada invocação cria uma instância temporária diferente e deve informar 5 serviços, 6 alertas e 0 incidentes, sendo 3 firing e 3 resolved, com storage=in-memory e volatile=true. Não exige modelo, banco ou segredos.

**O script não prepara dados para a arena nem para outro processo.** Ao encerrar, sua memória desaparece. Idempotência na mesma instância precisa ser verificada pelo teste de SeedService, não inferida apenas de dois comandos separados. Registrar a execução real desse script ao final de /speckit.implement.

## 3. Arena com inicialização automática

Somente quando houver autorização para consumo da API e configuração segura do modelo:

```bash
npm run arena -- "Liste os alertas firing e os serviços afetados" --strategies react --max-iterations 4
npm run arena -- "Liste os alertas firing e os serviços afetados" --strategies plan-and-execute --max-iterations 16
npm run arena -- "Abra um incidente high para api-gateway por latência elevada" --strategies react,plan-and-execute --max-iterations 16
```

Esperado:

- Arena informa que usa armazenamento volátil e semeia cada store ao iniciar.
- Cada estratégia parte dos mesmos cinco serviços/seis alertas, sem incidentes de runs anteriores.
- Action/observation são correlacionadas, resposta e métricas aparecem por estratégia.
- Incidente criado por uma estratégia não aparece na outra. Nova execução começa novamente nas fixtures.
- Efeitos ficam disponíveis somente na instância usada naquela execução; não prometer persistência entre comandos.
- Temperatura zero não garante mesma resposta do modelo; validação determinística usa fakes.

Não é necessário rodar npm run seed antes da arena. Inicialização usa o mesmo SeedService internamente.

## 4. Limites e validação da CLI

```bash
npm run arena -- "Consulte alertas e abra um incidente" --strategies react --max-interations 1
npm run arena -- "Liste alertas" --max-iterations 0
npm run arena -- "Liste alertas" --strategies desconhecida
npm run arena -- "Liste alertas" --max-iterations 2 --max-interations 3
npm run arena -- --help
```

Esperado: alias original é aceito e nunca envia mais de uma chamada. Se precisar continuar, retorna iteration_limit/exit 1 sem chamada extra final. Uso inválido retorna exit 2 antes de chamar modelo; help retorna 0 sem configuração ou conexão. Testar oito passos via fake, não depender de decisões de LLM real.

## 5. Precedência, cancelamento e timeout

Validar após implementação com modelos/transporte, relógio e sinais fake, sem OpenRouter nem espera real de 60s:

```bash
node --import tsx --test src/agents/model.test.ts src/agents/react.test.ts src/agents/plan-and-execute.test.ts src/services/arena-service.test.ts src/controllers/arena-controller.test.ts
```

Cenários esperados:

- Saída malformada ou combinação steps/answer inválida → failed/MODEL_OUTPUT_INVALID antes da capacidade dinâmica.
- Lista vazia com answer válido na última chamada permitida → completed, não iteration_limit.
- Após oito passos, revisão estruturalmente válida que ainda propõe trabalho → step_limit, sem nono executor, mesmo se essa foi a última chamada.
- Antes de oito passos, lista revisada acima da capacidade restante → failed/MODEL_OUTPUT_INVALID, sem truncar.
- Sem budget para revisão após o oitavo passo → iteration_limit sem envio adicional ou conclusão presumida. Usar orçamento suficiente nas fixtures que precisem efetivamente receber a revisão terminal.
- Sinal explícito pré-abortado → nenhuma chamada nem ferramenta iniciada; sinal durante execução → cancelled/EXECUTION_CANCELLED, com trace/métricas disponíveis e sem rollback do que já concluiu.
- Primeiro SIGINT/Ctrl+C na CLI ou AbortSignal injetado já abortado → abortar a comparação inteira, não iniciar estratégias restantes, sinalizar as não iniciadas sem inventar resultados e retornar exit 130. Segundo Ctrl+C força saída imediata com 130. Teste de subprocesso usa transporte simulado; nenhuma API real é necessária.
- Ferramenta em voo no momento do cancelamento → conclui naturalmente e sua observation é registrada; somente trabalho não iniciado é bloqueado.
- Timeout por requisição de 60s → failed/MODEL_TIMEOUT, tentativa enviada contada, sem retry; próxima estratégia ainda executa e código agregado é 1.
- Cancelamento explícito observado enquanto ativa tem precedência sobre timeout; todo AbortError não pode ser interpretado como cancelamento do usuário. Listener SIGINT é removido ao finalizar.

Códigos de saída: 0 todas concluídas/help; 1 falha/timeout/limite; 2 uso/configuração inválidos; 130 cancelamento explícito da comparação (Ctrl+C ou sinal injetado), dominando falhas anteriores. Respostas já finalizadas não são reclassificadas por sinal posterior.

## 6. Aceite e próxima fase

- npm run typecheck e npm test verdes no Node 22.
- Testes offline comprovam contrato do store, seed, isolamento e traces sem rede.
- Script seed executado na implementação, contagens verificadas e volatilidade informada.
- Nenhum requisito de conexão ou teste PostgreSQL para concluir a fase inicial.
- Smoke test remoto somente autorizado; se não realizado, registrar limitação sem confundir com testes offline.
- PostgreSQL/Sequelize entra em revisão posterior com pg, configuração, migrações e testes de paridade; MemoryStore então ficará só nos mocks. Nada da memória é transferido automaticamente.
- Não executar git push, exclusões ou operações destrutivas sem aprovação manual específica.

Referências: [plano](plan.md), [modelo](data-model.md), [contratos](contracts/reasoning-and-cli.md).
