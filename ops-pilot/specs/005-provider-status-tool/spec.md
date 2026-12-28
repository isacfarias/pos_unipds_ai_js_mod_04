# Feature Specification: Tool de status de provedores externos

**Feature Branch**: `005-provider-status-tool`

**Created**: 2026-12-28

**Status**: Draft

**Input**: User description: "Tool check_provider_status em src/agents/tools.ts: consulta a status page pública do provedor via API statuspage.io (sem chaves): github → https://www.githubstatus.com/api/v2/status.json, cloudflare → https://www.cloudflarestatus.com/api/v2/status.json. Parâmetro provider (enum: github|cloudflare, default: 'github', .describe() explicando). Descrição orientada a quando usar: suspeita de problema externo, 'é o nosso ou do provedor?', dependência fora do ar. Resiliência: timeout de 5s via AbortSignal.timeout; falha de rede ou 5xx → UMA nova tentativa; resposta validada com zod ({status: {indicator, description}}); qualquer falha final retorna string de erro legível como resultado da tool (erro é observação — nunca lançar exceção para fora da tool). Retorno compacto (indicador + descrição, uma linha), para não inflar o contexto. Teste: função de fetch injetável; testes cobrem sucesso, timeout e resposta inválida sem uso de rede (fake fetch)."

## Clarifications

### Session 2026-12-28

- Q: JSON inválido (200) ou HTTP 4xx disparam a única nova tentativa? → A: não — retry cobre apenas falha de rede, timeout e 5xx; 4xx e resposta inválida falham imediatamente com erro legível
- Q: Formato da linha compacta de sucesso? → A: `<provider>: <indicator> — <description>` (ex.: `github: none — All Systems Operational`), incluindo o nome do provedor
- Q: Conteúdo da string de erro? → A: provider + motivo curto (ex.: `github status indisponível: timeout após 5s`, `...: resposta inválida`), sem stack/body/segredos

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Verificar se a falha é nossa ou do provedor (Priority: P1)

Durante um incidente ou alerta firing, o plantonista pergunta ao agente se o problema pode ser externo. O agente invoca `check_provider_status` com o provedor relevante e recebe uma linha compacta com o indicador e a descrição atuais da status page pública — permitindo distinguir "é o nosso serviço" de "é o provedor".

**Why this priority**: É o único fluxo de valor da feature — a tool existe exatamente para essa dúvida recorrente de plantão.

**Independent Test**: Com fetch fake retornando a resposta canônica do statuspage.io, invocar a tool para `github` e `cloudflare` e verificar a linha compacta retornada — sem rede.

**Acceptance Scenarios**:

1. **Given** o provedor responde `{"status": {"indicator": "none", "description": "All Systems Operational"}}`, **When** o agente chama `check_provider_status` com `provider: "github"`, **Then** a tool retorna uma única linha `github: none — All Systems Operational`.
2. **Given** `provider` omitido, **When** a tool é invocada, **Then** consulta `github` (default).
3. **Given** o indicador degrado (ex.: `major`/`minor`/`critical`), **When** a tool retorna, **Then** a descrição correspondente vem na mesma linha compacta.

---

### User Story 2 - Falhas transitórias não derrubam o diagnóstico (Priority: P1)

A consulta à status page nunca vira exceção para o agente: timeout de 5s, falha de rede ou HTTP 5xx disparam UMA nova tentativa; se tudo falhar — ou a resposta não validar no schema — a tool retorna uma string de erro legível como resultado (o erro é uma observação do mundo, não uma exceção).

**Why this priority**: Uma tool que explode desvia o agente do diagnóstico; o contrato "erro como observação" é o comportamento esperado pelo LLM.

**Independent Test**: Fake fetch que (a) aborta por timeout, (b) rejeita, (c) responde 503 e (d) devolve JSON fora do schema — verificar retry único e a string de erro final, sem rede.

**Acceptance Scenarios**:

1. **Given** primeira tentativa falha (rede/5xx/timeout) e segunda responde OK, **When** a tool roda, **Then** retorna o status normalmente após exatamente uma nova tentativa.
2. **Given** ambas as tentativas falham, **When** a tool roda, **Then** retorna string de erro legível (não lança exceção).
3. **Given** resposta 200 com JSON inválido, **When** a tool roda, **Then** retorna erro legível de validação — o body não é propagado.
4. **Given** qualquer cenário de falha, **When** a tool conclui, **Then** o resultado é sempre uma string — nenhuma exceção sai da tool.

---

### User Story 3 - A tool se integra ao conjunto existente (Priority: P2)

`check_provider_status` entra em `OPS_TOOL_SCHEMAS`/`OPS_TOOL_NAMES`/`createOpsTools` junto às 5 tools atuais, com descrição seguindo as 6 regras (nome claro, quando usar — suspeita de problema externo, "é o nosso ou do provedor?", dependência fora do ar — `.describe()` no campo, enum explícito, default documentado, retorno esperado).

**Why this priority**: Sem registro no conjunto, o agente não a descobre; a descrição orientada a "quando usar" evita chamadas indevidas.

**Independent Test**: `OPS_TOOL_SCHEMAS` lista os 6 nomes; `createOpsTools` retorna 6 tools; descrição menciona o uso em suspeita de problema externo.

**Acceptance Scenarios**:

1. **Given** o conjunto de tools, **When** inspecionado, **Then** contém `check_provider_status` com schema strict (`provider` ∈ {`github`,`cloudflare`}, default `github`).
2. **Given** a descrição da tool, **When** lida, **Then** indica uso para suspeita de problema externo/dependência fora do ar e o formato do retorno.

---

### Edge Cases

- Resposta 4xx (ex.: 404/429) e 200 com JSON inválido: não são transitórios — falham imediatamente com erro legível, sem consumir a tentativa extra.
- JSON válido com `indicator` desconhecido: passa no schema (string livre) e é retornado como está — observação fiel da status page.
- Timeout exato de 5s por tentativa (cada tentativa tem seu próprio `AbortSignal.timeout(5000)`).
- Provider fora do enum: rejeitado pelo schema Zod strict na borda da tool.
- Retorno sempre string: sucesso → uma linha `<provider>: <indicator> — <description>`; falha → mensagem legível única (sem stack, sem body, sem segredos).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: MUST existir a tool `check_provider_status` em `src/agents/tools.ts`, registrada em `OPS_TOOL_SCHEMAS`, `OPS_TOOL_NAMES` e `createOpsTools`.
- **FR-002**: A tool MUST consultar a API pública do statuspage.io do provedor: `github` → `https://www.githubstatus.com/api/v2/status.json`, `cloudflare` → `https://www.cloudflarestatus.com/api/v2/status.json`; sem chaves/autenticação.
- **FR-003**: O parâmetro `provider` MUST ser enum strict `github | cloudflare` com default `github` e `.describe()` explicando os valores.
- **FR-004**: A descrição da tool MUST orientar o quando usar: suspeita de problema externo, "é o nosso ou do provedor?", dependência fora do ar — seguindo as 6 regras.
- **FR-005**: Cada tentativa MUST ter timeout de 5s via `AbortSignal.timeout(5000)`; falha de rede, timeout ou HTTP 5xx dispara exatamente UMA nova tentativa (máximo 2 requisições); HTTP 4xx e resposta 200 com JSON inválido falham imediatamente, sem retry.
- **FR-006**: A resposta MUST ser validada por Zod no shape `{ status: { indicator: string, description: string } }`.
- **FR-007**: Nenhuma falha MUST sair como exceção: resultado final é sempre uma string — sucesso em uma linha `<provider>: <indicator> — <description>`, falha como mensagem legível de erro no formato `<provider> status indisponível: <motivo curto>` (sem stack/body/segredos).
- **FR-008**: A função de fetch MUST ser injetável (via dependência da tool/service), permitindo testes sem rede.
- **FR-009**: Testes MUST cobrir, com fake fetch: sucesso (ambos os providers e default), timeout/erro de rede com retry único, 5xx com retry, falha total retornando erro legível e resposta 200 inválida — tudo sem rede.

### Key Entities

- **ProviderStatusResponse**: payload do statuspage.io — `{ status: { indicator, description } }`; `indicator` é string livre (ex.: `none`, `minor`, `major`, `critical`).
- **Provider**: enum fechado `github | cloudflare` com mapa para a URL da status page.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das invocações da tool retornam uma string — zero exceções propagadas, em qualquer cenário de falha.
- **SC-002**: Resposta de sucesso cabe em uma única linha (`<provider>: <indicator> — <description>`).
- **SC-003**: No máximo 2 requisições por invocação (1 tentativa + 1 retry); cada tentativa limitada a 5s.
- **SC-004**: Todos os testes da tool rodam sem acesso à rede (`npm test` verde em ambiente offline).
- **SC-005**: `npm run typecheck` e `npm test` permanecem verdes.

## Assumptions

- Apenas `github` e `cloudflare` no enum por ora — novos provedores entram estendendo o mapa de URLs.
- HTTP 4xx e JSON inválido não são transitórios: falha imediata com erro legível — confirmado em clarificação (retry único cobre rede, timeout e 5xx).
- `indicator` é string livre no schema (statuspage.io pode introduzir novos valores); a tool repassa fielmente.
- A URL é constante por provedor (não configurável via env) — endpoints públicos estáveis do statuspage.io.
- O fetch injetável segue o padrão de injeção já usado no projeto (deps no `OperationalService`/`createOpsTools`), definido no plano.
