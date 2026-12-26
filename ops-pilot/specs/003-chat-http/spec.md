# Feature Specification: Endpoint HTTP /chat

**Feature Branch**: `003-chat-http`

**Created**: 2026-12-26

**Status**: Draft

**Input**: User description: "POST /chat em src/http/server.ts (ou padrão express); body {message, strategy?, reflect?} validando com zod; default react. 200 {answer, trace, metrics}; 400 body invalido (issues do zod); 422 estrategia desconhecida; timeout 180s -> 504. Registry em src/agents/index.ts (nome -> estrategia; reflect aplica withReflection). Teste de Integração com estrategia fake deterministica, sem rede;"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Perguntar ao copiloto via HTTP (Priority: P1)

Um cliente HTTP (front, curl, outro serviço) envia `POST /chat` com uma mensagem do plantonista e recebe a resposta da estratégia de raciocínio com trace e métricas — o mesmo `ReasoningResult` que a arena produz, agora exposto via API.

**Why this priority**: É o único fluxo de valor da feature — sem o endpoint funcional, validação, registry e timeout não têm utilidade.

**Independent Test**: `POST /chat` com `{"message": "..."}` usando estratégia fake registrada retorna 200 com `answer`, `trace` e `metrics` — sem rede.

**Acceptance Scenarios**:

1. **Given** body `{"message": "como está o plantão?"}`, **When** o servidor processa, **Then** responde 200 com `{answer, trace, metrics}` produzidos pela estratégia `react` (default).
2. **Given** body com `"strategy": "plan-and-execute"`, **When** processa, **Then** a resposta vem da estratégia indicada.
3. **Given** body com `"reflect": true`, **When** processa, **Then** a estratégia escolhida é decorada por `withReflection` (equivalente à variante `reflect:<base>` da arena).

---

### User Story 2 - Erros de borda previsíveis e tipados (Priority: P2)

O cliente recebe códigos e corpos de erro consistentes: 400 para body inválido (com issues do zod), 422 para estratégia desconhecida e 504 quando a execução excede o timeout do servidor.

**Why this priority**: Contratos de erro claros são o que tornam a API consumível por outros serviços; ambiguidade em erro vira acoplamento frágil.

**Independent Test**: Enviar bodies malformados, estratégia inexistente e estratégia fake que excede o timeout → 400 com issues, 422 com nome rejeitado, 504.

**Acceptance Scenarios**:

1. **Given** body sem `message`, com `message` vazia ou com tipos errados, **When** processa, **Then** 400 com lista de issues do zod descrevendo cada violação.
2. **Given** `"strategy": "bogus"`, **When** processa, **Then** 422 identificando a estratégia desconhecida.
3. **Given** uma execução que ultrapassa 180 segundos, **When** o timeout do servidor dispara, **Then** 504 e a execução interna é cancelada (AbortSignal), sem novas chamadas ao modelo.

---

### User Story 3 - Registry de estratégias desacoplado (Priority: P3)

Um registry central (`src/agents/index.ts`) mapeia nome → fábrica de estratégia; a flag `reflect` aplica o decorador sobre qualquer nome registrado. Testes injetam estratégias fake determinísticas sem tocar rede ou configuração real.

**Why this priority**: É a superfície de extensão — novas estratégias se tornam disponíveis na API apenas registrando um nome.

**Independent Test**: Registrar uma estratégia fake no registry, chamar `/chat` com seu nome e com `reflect: true` e verificar a resposta e a aplicação do decorador.

**Acceptance Scenarios**:

1. **Given** o registry padrão, **When** o servidor resolve `"react"` ou `"plan-and-execute"`, **Then** instancia a estratégia correspondente com as dependências do ambiente.
2. **Given** testes de integração, **When** o registry recebe uma estratégia fake, **Then** `/chat` a usa deterministicamente, sem ler `.env` nem acessar rede.

---

### Edge Cases

- Body JSON malformado ou `Content-Type` incorreto? → 400 com issue de parsing, mesmo formato de erro de validação.
- `message` fora do contrato comum (vazia, >10.000 chars)? → 400 via issues do zod.
- `reflect: true` em estratégia desconhecida? → 422 (a resolução do nome precede a decoração).
- Execução que termina com status ≠ `completed` (falha, limites, cancelamento)? → ver Assumptions: resposta HTTP com o status e erro públicos da run.
- `reflect` combinado com `strategy`? → aplica `withReflection` sobre a base escolhida (`reflect:react`, `reflect:plan-and-execute` equivalentes).
- Timeout durante uma tool call ou chamada ao modelo? → o AbortSignal propaga; o run termina `cancelled` e o handler responde 504.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST expor `POST /chat` aceitando JSON `{message: string, strategy?: string, reflect?: boolean}` validado por schema na borda.
- **FR-002**: `strategy` MUST ter default `"react"`; `reflect` MUST ter default `false`.
- **FR-003**: Em sucesso, a resposta MUST ser 200 com `{answer, trace, metrics}` do `ReasoningResult`.
- **FR-004**: Body inválido MUST retornar 400 com as issues do zod (cada violação identificada), sem executar estratégia.
- **FR-005**: Estratégia não registrada MUST retornar 422 com o nome rejeitado, sem executar.
- **FR-006**: `reflect: true` MUST envolver a estratégia com `withReflection` (feature 002).
- **FR-007**: Execução excedendo 180 segundos MUST abortar o run via AbortSignal e responder 504.
- **FR-008**: Um registry em `src/agents/index.ts` MUST mapear nome → fábrica de estratégia, permitindo injeção de fakes em testes.
- **FR-009**: O servidor MUST usar armazenamento volátil semeado (MemoryStore), isolado do processo, e expor o aviso de volatilidade apenas em logs/startup — nunca no contrato HTTP.
- **FR-010**: Erros internos previsíveis MUST seguir os códigos públicos de erro da feature 001 (ex.: `MODEL_TIMEOUT`, `MODEL_OUTPUT_INVALID`), sem vazar stack ou payload bruto.

### Key Entities *(include if feature involves data)*

- **ChatRequest**: body do endpoint — `message` (obrigatória), `strategy` (opcional, default react), `reflect` (opcional, default false).
- **StrategyRegistry**: mapa nome → fábrica de `ReasoningStrategy` com as dependências do ambiente; `reflect` decora a fábrica resolvida.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `POST /chat` com body válido e estratégia fake retorna 200 contendo `answer`, `trace` (array) e `metrics` (`llmCalls`, `latencyMs`) — verificável em teste sem rede.
- **SC-002**: Body inválido retorna 400 com array de issues contendo campo e motivo de cada violação; nenhuma estratégia é instanciada.
- **SC-003**: Estratégia desconhecida retorna 422 com o nome informado no corpo do erro.
- **SC-004**: Execução acima de 180s retorna 504 e o sinal de cancelamento interrompe a estratégia (observável no resultado interno).
- **SC-005**: `reflect: true` adiciona eventos `critique` ao trace e soma chamadas extras nas métricas, equivalente à arena.
- **SC-006**: Toda a superfície é testável sem rede, `.env` ou processo externo (servidor sobe em porta efêmera dentro do teste).

## Assumptions

- Run que termina com status ≠ `completed` responde **200** com `{status, answer, trace, metrics, error?}` — a execução foi processada; o resultado carrega o estado terminal. O 504 é reservado ao timeout do **servidor** (o cliente nem recebe o resultado do run). Interpretação alternativa (500 para status de falha) descartada: a falha do modelo é um resultado válido do domínio, não um erro HTTP do servidor.
- Body JSON malformado ou `Content-Type` não-JSON responde 400 no mesmo formato de issues (normalizado para o contrato de erro).
- O `strategy` do body aceita apenas nomes de base (`react`, `plan-and-execute`); variantes `reflect:*` são obtidas via flag `reflect`, não por nome.
- O servidor mantém **um MemoryStore semeado por processo** (estado operacional compartilhado entre requests, como um serviço real); testes injetam store/registry independentes.
- Porta via `PORT` (default `3000`); script `npm run serve` (ou `server`) para produção local.
- Autenticação/rate-limit estão fora de escopo — API interna de estudo.
- Express é o framework (constituição: framework HTTP do projeto quando houver interface HTTP); dependência adicionada nesta feature.
