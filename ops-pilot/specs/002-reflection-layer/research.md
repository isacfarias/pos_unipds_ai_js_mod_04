# Research: Camada Reflection (002)

Decisões técnicas derivadas da spec e do código existente da feature 001.

## 1. Compartilhamento de orçamento entre base e reflexão

**Decision**: Estender `ReasoningStrategy.run` com parâmetro opcional `run(input, ctx?: { budget?: BudgetController })`. A arena continua chamando `run(input)`; o decorador chama `base.run(input, { budget })` com o controlador compartilhado.

**Rationale**: Cada estratégia hoje cria `new BudgetController(maxIterations)` dentro de `run` (budget por run). Para crítico/regeneração contarem no mesmo limite, o decorador precisa injetar a instância — sem quebrar o contrato público `run(input)` nem criar uma segunda fábrica de estratégia. Parâmetro opcional mantém retrocompatibilidade total.

**Alternatives considered**: (a) `budget` fixo em deps — compartilharia orçamento entre runs distintos do mesmo objeto, violando "orçamento por run"; (b) `withReflection` receber fábrica de estratégia em vez de instância — quebraria a assinatura pedida (`withReflection(strategy, ops)`); (c) orçamento separado para reflexão — distorce `llmCalls` e o limite real.

## 2. Veredito estruturado do crítico

**Decision**: Chamada única de modelo via transporte instrumentado, com saída JSON `{approved: boolean, feedback: string}` extraída e validada por `z.strictObject` — mesmo padrão do planner/replanner da feature 001 (`parseReplan`).

**Rationale**: Consistência com o mecanismo já validado; `withStructuredOutput` adicionaria caminho alternativo de contagem e possível chamada extra de binding — o prompt + validação na borda já entrega saída estruturada com uma chamada.

**Alternatives considered**: `withStructuredOutput` do ChatOpenAI (rejeitado — caminho adicional fora do padrão estabelecido); análise heurística de texto livre (rejeitado — não é determinística nem validável por schema).

## 3. Regeneração sem efeitos colaterais

**Decision**: Regeneração é uma chamada de modelo textual: contexto = input original, resposta anterior, feedback do crítico e observações do trace (JSON estável). Nenhuma ferramenta é reexecutada.

**Rationale**: Re-rodar a estratégia duplicaria mutações (incidentes abertos em dobro no store). As observações já contêm os dados coletados — suficiente para revisar a resposta.

**Alternatives considered**: Reexecutar `base.run` com feedback injetado no input (rejeitado — duplica tool calls e mutações; ver spec Assumptions).

## 4. Continuação do trace

**Decision**: `TraceCollector` aceita eventos iniciais no construtor (`new TraceCollector(existing)`), preservando `seq` e permitindo anexar `critique`/`answer` após o trace da base.

**Rationale**: O decorador precisa continuar a numeração do trace da base sem reescrever eventos; dedupe por toolCallId também é preservado via os sets internos inicializados a partir dos eventos existentes.

**Alternatives considered**: Concatenar eventos manualmente com seq recalculado fora do coletor (rejeitado — duplica lógica de ordenação e dedupe).

## 5. Nomes de estratégia refletiva na arena

**Decision**: `--strategies` aceita `reflect:react` e `reflect:plan-and-execute` além dos nomes base. No controller, prefixo `reflect:` constrói a estratégia base pelo sufixo e envolve com `withReflection` usando as mesmas deps (makeModel, tools, sinal, relógio).

**Rationale**: Reutiliza todo o wiring existente (store isolado por estratégia via ArenaService); o nome composto é autoexplicativo na saída.

**Alternatives considered**: Flag `--reflection` global (rejeitado — impediria comparar base vs refletida na mesma execução); nomes avulsos `react-reflection` (rejeitado — prefixo `reflect:` é mais claro e extensível).

## 6. Semântica de término da camada

**Decision**: Regras da feature 001 aplicadas às chamadas extras: veredito malformado → `failed`/`MODEL_OUTPUT_INVALID`; orçamento esgotado antes da próxima chamada → `iteration_limit` sem enviar; timeout → `failed`/`MODEL_TIMEOUT`; sinal → `cancelled`. `maxReflection` esgotado sem aprovação → `completed` com a última resposta regenerada (o esgotamento não é falha — é o critério de parada).

**Rationale**: Precedência estrutura→capacidade já definida nos contratos da feature 001; o limite de reflexões é um parâmetro de produto, não um erro — o usuário recebe a melhor resposta disponível.
