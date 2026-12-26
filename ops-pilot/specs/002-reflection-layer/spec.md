# Feature Specification: Camada Reflection

**Feature Branch**: `002-reflection-layer`

**Created**: 2026-12-21

**Status**: Draft

**Input**: User description: "Camada Reflection: withReflection(strategy, ops) decora qualquer ReasoningStrategy: executa a base; um critico (mesmo modelo, saida estruturada {approved, feedback}) avalia a resposta contra as observações do trace; se reprovar, regenera com o feedback no contexto; para em approved ou maxReflection (default 2). Evento "critique" no trace; metricas somam as chamadas extras. Arena: reflect:react e reflect:plan-and-execute"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Decorador de reflexão sobre qualquer estratégia (Priority: P1)

O plantonista (ou a arena) executa uma estratégia decorada por `withReflection`. A execução base ocorre normalmente; ao final, um crítico com saída estruturada `{approved, feedback}` avalia a resposta produzida em relação às observações registradas no trace. Se aprovado, o resultado da base é devolvido; se reprovado, a resposta é regenerada considerando o feedback, e o ciclo repete até aprovação ou até esgotar `maxReflection` (padrão 2) rodadas de regeneração.

**Why this priority**: É o núcleo da feature — o padrão Reflection aplicado como decorador transparente sobre o contrato `ReasoningStrategy` existente, reutilizável por qualquer estratégia presente ou futura.

**Independent Test**: Executar a versão decorada de uma estratégia qualquer e verificar: resposta aprovada no primeiro crítico devolve o resultado da base; reprovação gera nova resposta com o feedback aplicado; esgotamento do limite devolve a última resposta gerada com o trace registrando cada avaliação.

**Acceptance Scenarios**:

1. **Given** uma estratégia decorada cujo run base completa, **When** o crítico aprova a resposta, **Then** o resultado final é a resposta da base, com um evento `critique` registrando a aprovação e nenhuma regeneração.
2. **Given** uma estratégia decorada, **When** o crítico reprova a primeira resposta, **Then** uma nova resposta é gerada considerando o feedback e as observações já coletadas, e um novo ciclo de avaliação ocorre.
3. **Given** regenerações sucessivas todas reprovadas, **When** `maxReflection` rodadas se esgotam, **Then** a última resposta gerada é devolvida e o trace mostra cada reprovação.
4. **Given** uma base que termina em `failed`, `cancelled` ou limite, **When** a camada de reflexão processa, **Then** o resultado passa sem avaliação ou regeneração.

---

### User Story 2 - Visibilidade no trace e métricas agregadas (Priority: P2)

Cada avaliação do crítico aparece no trace como evento `critique`, permitindo auditar por que a resposta mudou. As métricas do resultado decorado somam todas as chamadas de modelo — base, críticos e regenerações — e a latência total.

**Why this priority**: Sem visibilidade, o decorador se comporta como caixa-preta; a rastreabilidade é requisito central do contrato comum desde a feature 001.

**Independent Test**: Comparar o trace e `llmCalls` de uma execução decorada com a mesma execução sem decorador, verificando eventos `critique` por avaliação e contagem total de chamadas.

**Acceptance Scenarios**:

1. **Given** um run decorado com uma reprovação seguida de aprovação, **When** o resultado é inspecionado, **Then** o trace contém dois eventos `critique` e `llmCalls` inclui base + 2 críticos + 1 regeneração.
2. **Given** aprovação imediata, **When** o resultado é inspecionado, **Then** `llmCalls` soma base + 1 crítico e nenhuma chamada de regeneração.

---

### User Story 3 - Estratégias refletivas na arena (Priority: P3)

A arena aceita os nomes `reflect:react` e `reflect:plan-and-execute` em `--strategies`, executando as variantes decoradas com o mesmo isolamento de store, orçamento e formatação de saída das demais.

**Why this priority**: É a superfície de uso da feature — só tem valor pleno quando as variantes refletivas são comparáveis lado a lado com as bases na arena.

**Independent Test**: Rodar a arena com `reflect:react` e `react` na mesma entrada e observar duas execuções independentes, cada uma com trace e métricas próprios.

**Acceptance Scenarios**:

1. **Given** `--strategies reflect:react`, **When** a arena roda, **Then** uma execução com reflexão é exibida como `reflect:react` com suas métricas agregadas.
2. **Given** uma combinação de nomes base e `reflect:*`, **When** a arena roda, **Then** cada estratégia executa com store e orçamento isolados, na ordem solicitada.

---

### Edge Cases

- O que acontece quando a resposta do crítico é malformada ou inválida (fora do formato estruturado)? → a tentativa conta no orçamento e a execução segue as regras de saída inválida da feature 001.
- Como a camada se comporta quando o orçamento de chamadas acaba durante uma avaliação ou regeneração? → o limite compartilhado do run se aplica: a chamada seguinte é bloqueada e o resultado termina como `iteration_limit`.
- E se o crítico aprovar mas o resultado base já esgotou o orçamento? → a avaliação aprovada na última chamada permitida vale; gastar todo o orçamento não invalida uma conclusão já obtida.
- O que ocorre com cancelamento durante crítico ou regeneração? → o run decorado termina `cancelled`, preservando trace e métricas disponíveis, sem iniciar novas rodadas.
- Uma resposta reprovada pode acionar ferramentas novamente? → não: a regeneração é uma revisão textual da resposta usando observações e feedback, sem executar ferramentas (ver Assumptions).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST oferecer um decorador `withReflection` aplicável a qualquer `ReasoningStrategy`, preservando o contrato `run(input) → { status, answer, trace, metrics }` da feature 001.
- **FR-002**: O decorador MUST executar a estratégia base primeiro e capturar seu resultado completo (resposta, trace e métricas).
- **FR-003**: Após um run base com status `completed`, um crítico MUST avaliar a resposta em relação às observações do trace, produzindo um veredito estruturado `{approved: boolean, feedback: string}`.
- **FR-004**: O crítico MUST usar a mesma configuração de modelo do run (fábrica central da feature 001), respeitando orçamento compartilhado, timeout e sinal de cancelamento.
- **FR-005**: Quando `approved` é verdadeiro, o decorador MUST devolver a resposta avaliada e encerrar sem regenerações adicionais.
- **FR-006**: Quando `approved` é falso, o decorador MUST regenerar a resposta incluindo o feedback e as observações disponíveis no contexto, sem reexecutar ferramentas nem criar novos efeitos colaterais.
- **FR-007**: O ciclo avaliar→regenerar MUST parar quando `approved` ou quando `maxReflection` rodadas de regeneração se esgotarem; o valor padrão MUST ser 2.
- **FR-008**: Esgotado `maxReflection` sem aprovação, o decorador MUST devolver a última resposta gerada, mantendo o trace completo das reprovações.
- **FR-009**: Resultados base com status diferente de `completed` MUST passar pelo decorador sem avaliação nem regeneração.
- **FR-010**: Cada avaliação do crítico MUST registrar um evento `critique` no trace, contendo o veredito/feedback público; eventos permanecem sequenciados e determinísticos.
- **FR-011**: `metrics.llmCalls` MUST somar todas as chamadas de modelo do run decorado (base + críticos + regenerações); `latencyMs` MUST cobrir a execução total.
- **FR-012**: A arena MUST aceitar `reflect:react` e `reflect:plan-and-execute` em `--strategies`, executando as variantes decoradas com isolamento de store e orçamento por estratégia, como qualquer outro nome.
- **FR-013**: Erros previsíveis (veredito malformado, timeout, limite, cancelamento) MUST seguir os mesmos códigos de erro e status públicos definidos na feature 001.

### Key Entities *(include if feature involves data)*

- **ReflectionVerdict**: veredito estruturado do crítico — `approved` (booleano) e `feedback` (texto público orientando a próxima regeneração).
- **ReflectionOptions**: opções do decorador — `maxReflection` (inteiro positivo, padrão 2); demais dependências herdadas do contrato comum de estratégias.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Executando uma estratégia decorada com crítico que aprova de imediato, o resultado contém exatamente um evento `critique` de aprovação e `llmCalls` igual a base + 1.
- **SC-002**: Com reprovação seguida de aprovação, o resultado contém dois eventos `critique`, `llmCalls` igual a base + 3 (2 críticos + 1 regeneração) e a resposta final reflete o feedback aplicado.
- **SC-003**: `maxReflection` limita regenerações ao valor configurado (padrão 2); nenhuma chamada extra ocorre após o esgotamento.
- **SC-004**: Execuções decoradas não reexecutam ferramentas: as mutações do store (ex.: incidentes abertos) permanecem idênticas às do run base.
- **SC-005**: `reflect:react` e `reflect:plan-and-execute` são selecionáveis via `--strategies` e exibem nome, status, trace e métricas próprios na saída da arena.
- **SC-006**: Todos os cenários acima são verificáveis em testes determinísticos sem rede (modelo fake), e a camada funciona com chamadas reais quando configurada.

## Assumptions

- A regeneração é uma **revisão textual** da resposta: usa o feedback do crítico e as observações do trace como contexto, **sem** reexecutar a estratégia ou suas ferramentas — evitando efeitos colaterais duplicados (ex.: incidentes duplicados). Interpretação alternativa (re-rodar a estratégia inteira) foi descartada por duplicar mutações.
- `maxReflection` conta **rodadas de regeneração** (tentativas de correção), não avaliações: com o padrão 2, o pior caso é base + 3 críticos + 2 regenerações.
- O veredito `{approved, feedback}` usa o mesmo mecanismo de saída estruturada do plano (JSON validado por schema na borda), sem canal privado.
- `reflect:<base>` é o esquema de nomes para variantes decoradas; apenas os dois nomes listados são suportados nesta feature.
- O orçamento de `maxIterations` permanece compartilhado por run: chamadas de crítico e regeneração contam no mesmo limite das demais.
- Cancelamento e timeout herdam integralmente a semântica da feature 001 (AbortSignal, `MODEL_TIMEOUT`, exit 130 na CLI).
