# Feature Specification: Persistência SQLite de Operações

**Feature Branch**: `004-sqlite-persistence`

**Created**: 2026-12-26

**Status**: Draft

**Input**: User description: "Persistência real de operações: SqliteOpsStore (src/store/sqlite-ops-store.ts) implementando a interface OpsStore (ou equivalente) existente via node:sqlite (DatabaseSync); caminho em OPSPILOT_DB (default ./data/opspilot.db); ':memory:' nos testes; 4 tabelas — services, alerts, incidents, runbooks — espelhando os tipos atuais do domínio (incidents ganham resolved_at e summary, anuláveis); DDL idempotente no construtor; CHECK em todo campo de domínio fechado (tier, severity, status); seed idempotente = cenário Mercadinho do Mock (5 serviços, 6 alertas: 3 firing, 3 resolved, runbooks de checkout/payments/auth); prepared statements em toda query, sem SQL concatenado; tools novas: list_incidents(status open|resolved|all, default open) e consultar_runbook(service) — descrição pelas 6 regras; composição injeta o SqliteOpsStore; mock in-memory fica apenas para testes e bench; data/ no .gitignore; revisar descrições de src/agents/tools.ts pelas 6 regras (divisão do open_incident: quando usar; .describe() em todo campo; enums); testes ':memory:' de seed, abrir/listar/resolver, filtros e CHECKs; testes das tools existentes passam a rodar sobre ':memory:'"

## Clarifications

### Session 2026-12-26

- Q: Quais valores o campo fechado `tier` dos serviços pode assumir? → A: `critical` | `high` | `medium` | `low` (mesmos rótulos de severity)
- Q: O que "checkout" significa em "runbooks de checkout/payments/auth"? → A: runbook do fluxo de checkout associado ao serviço `payments`; seed tem 3 runbooks (checkout-flow→payments, payments, auth)
- Q: Quem preenche `summary` em incidents e quando? → A: `summary` é obrigatório ao resolver — `resolve_incident` exige o parâmetro; a coluna é anulável apenas porque incidentes `open` não o possuem
- Q: Qual o formato da entidade Runbook? → A: passos estruturados e ordenados (não texto livre); múltiplos runbooks por serviço; `consultar_runbook` retorna os runbooks do serviço com seus passos
- Q: O que são as "6 regras" das descrições de tools? → A: checklist de boas práticas — nome claro, quando usar, `.describe()` em cada campo, enums explícitos, defaults documentados, retorno esperado e divisão de responsabilidades entre tools

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Estado do plantão persiste em disco (Priority: P1)

O plantonista abre, lista e resolve incidentes e consulta alertas/serviços com os dados vindos de um banco SQLite real em vez de um store volátil: reiniciar o processo não perde o estado operacional. A composição da aplicação injeta `SqliteOpsStore` atrás da porta `StorePort` existente.

**Why this priority**: É o valor central da feature — sem persistência real, todo o resto (runbooks, novas tools, seed) não tem base.

**Independent Test**: Subir a aplicação apontando `OPSPILOT_DB` para um arquivo temporário, abrir um incidente, reiniciar o processo e verificar que o incidente continua listado.

**Acceptance Scenarios**:

1. **Given** `OPSPILOT_DB` apontando para um caminho novo, **When** a aplicação sobe, **Then** o arquivo é criado e as 4 tabelas existem com os dados seed do cenário Mercadinho.
2. **Given** a aplicação rodando, **When** o plantonista abre um incidente e o processo reinicia, **Then** o incidente aberto permanece visível com status `open`.
3. **Given** `OPSPILOT_DB` ausente, **When** a aplicação sobe, **Then** usa `./data/opspilot.db` como default e cria o diretório se necessário.

---

### User Story 2 - Seed idempotente do cenário Mercadinho (Priority: P1)

Subir a aplicação (ou rodar o seed) sobre um banco já populado não duplica nem diverge dados: os 5 serviços, 6 alertas (3 firing, 3 resolved) e os runbooks de checkout/payments/auth são inseridos de forma idempotente, reaproveitando a semântica de `applyFixtures` (IDs iguais com conteúdo idêntico são ignorados; mesmo ID com conteúdo divergente é conflito).

**Why this priority**: Sem seed idempotente, cada restart corromperia o cenário-base que sustenta tools, arena e demos.

**Independent Test**: Aplicar o seed duas vezes sobre o mesmo banco `:memory:` e verificar contagens inalteradas e ausência de duplicatas; aplicar seed com ID existente e conteúdo divergente e observar erro sem alteração parcial.

**Acceptance Scenarios**:

1. **Given** um banco vazio, **When** o seed roda, **Then** existem 5 serviços, 6 alertas e 3 runbooks (fluxo de checkout→`payments`, `payments`, `auth`).
2. **Given** um banco já seedado, **When** o seed roda novamente, **Then** nenhuma linha é duplicada ou alterada.
3. **Given** um fixture com ID existente e conteúdo divergente, **When** o seed roda, **Then** falha com erro de conflito e nenhuma escrita parcial permanece.

---

### User Story 3 - Ferramentas de incidentes e runbook para o agente (Priority: P2)

O agente ganha `list_incidents` (filtro `status`: `open` | `resolved` | `all`, default `open`) e `consultar_runbook` (por `service`), e todas as descrições de tools em `src/agents/tools.ts` — novas e existentes — seguem as 6 regras de descrição (nome claro, quando usar, `.describe()` em cada campo, enums explícitos, defaults documentados, retorno esperado e divisão de responsabilidades), incluindo a distinção clara de quando usar `open_incident` versus `list_incidents`/`resolve_incident`.

**Why this priority**: Persistência sem tools novas já entrega valor, mas o agente só consulta histórico de incidentes e runbooks com elas — é o ganho funcional visível.

**Independent Test**: Com store `:memory:` seedado, invocar `list_incidents` com cada valor de `status` e `consultar_runbook` para um serviço com e sem runbook, verificando os resultados.

**Acceptance Scenarios**:

1. **Given** incidentes open e resolved no banco, **When** `list_incidents` roda sem `status`, **Then** retorna apenas os `open`.
2. **Given** o mesmo banco, **When** `list_incidents` roda com `status: "all"`, **Then** retorna open e resolved.
3. **Given** um serviço com runbook, **When** `consultar_runbook` roda, **Then** retorna os runbooks com passos ordenados; para serviço sem runbook, retorna resposta clara de ausência.
4. **Given** as descrições das tools, **When** inspecionadas, **Then** cada campo de input tem `.describe()` e valores de enum explícitos.

---

### User Story 4 - Store em memória restrito a testes e bench (Priority: P3)

`MemoryStore` deixa de ser a composição padrão e passa a existir apenas para testes e para o bench (cenários reproduzíveis); todos os testes de store e de tools rodam sobre `SqliteOpsStore` com `:memory:`.

**Why this priority**: Garante que o comportamento testado é o comportamento real de produção, mantendo o bench determinístico.

**Independent Test**: `npm test` e `npm run typecheck` verdes com suites de store/tools rodando sobre `:memory:`; bench continua executando os mesmos cenários.

**Acceptance Scenarios**:

1. **Given** a suíte de testes, **When** executada, **Then** os testes de tools e do store usam `SqliteOpsStore(":memory:")` e passam.
2. **Given** o bench, **When** executado, **Then** continua reproduzindo os cenários com o store em memória.

---

### Edge Cases

- Banco existente com schema antigo/ausente: o DDL idempotente do construtor cria o que falta sem derrubar dados.
- `resolved_at`/`summary` anuláveis: incidente `open` com `resolved_at` preenchido (ou `resolved` sem ele) é rejeitado pelo CHECK/domínio.
- Inserção fora dos enums (severity, status, tier): violação de `CHECK` propaga como erro de domínio, não como crash opaco.
- `consultar_runbook` para serviço inexistente ou sem runbook: resposta informativa, sem erro de tool.
- Dois processos abrindo o mesmo arquivo: `DatabaseSync` serializa escritas; comportamento documentado como fora de escopo de concorrência multi-processo.
- `:memory:` em produção: reservado a testes/bench; a composição real nunca usa `:memory:` como fallback silencioso.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST persistir o estado operacional em SQLite via `node:sqlite` (`DatabaseSync`), em `SqliteOpsStore` (`src/store/sqlite-ops-store.ts`) implementando a porta de store existente (`StorePort`/`OpsStore`).
- **FR-002**: O caminho do banco MUST vir de `OPSPILOT_DB`, com default `./data/opspilot.db`; `:memory:` MUST ser usado somente em testes e bench — nunca como fallback silencioso em produção.
- **FR-003**: O construtor MUST executar DDL idempotente (`CREATE TABLE IF NOT EXISTS`) para as tabelas `services`, `alerts`, `incidents` e `runbooks`, espelhando os tipos de domínio; `incidents` inclui `resolved_at` e `summary` anuláveis (`summary` obrigatório ao resolver — ver FR-008a).
- **FR-004**: Toda coluna de domínio fechado (severity, status, tier e equivalentes) MUST ter constraint `CHECK` no banco; violações propagam como erros de domínio.
- **FR-005**: Toda query MUST usar prepared statements; SQL construído por concatenação de strings é proibido.
- **FR-006**: O seed MUST ser idempotente e reproduzir o cenário Mercadinho do mock: 5 serviços, 6 alertas (3 firing, 3 resolved) e 3 runbooks — um do fluxo de checkout associado a `payments`, um de `payments` e um de `auth`; IDs replicados com conteúdo idêntico são ignorados e conteúdo divergente gera conflito sem escrita parcial.
- **FR-007**: A composição da aplicação (serve/CLI) MUST injetar `SqliteOpsStore`; `MemoryStore` fica restrito a testes e ao bench.
- **FR-008**: MUST existir a tool `list_incidents` com parâmetro `status` ∈ {`open`, `resolved`, `all`}, default `open`.
- **FR-008a**: A tool `resolve_incident` MUST exigir o parâmetro `summary` (resumo da resolução), persistido no incidente junto de `resolved_at`; a resolução sem `summary` MUST falhar na validação da borda.
- **FR-009**: MUST existir a tool `consultar_runbook` com parâmetro `service`, retornando os runbooks do serviço com seus passos ordenados, ou resposta clara de ausência.
- **FR-010**: As descrições de todas as tools em `src/agents/tools.ts` MUST seguir as 6 regras de descrição: nome claro, quando usar (incluindo a divisão entre `open_incident`, `list_incidents` e `resolve_incident`), `.describe()` em cada campo de schema, enums com valores válidos explícitos, defaults documentados e retorno esperado declarado.
- **FR-011**: `data/` MUST constar no `.gitignore`.
- **FR-012**: Testes MUST cobrir sobre `:memory:`: seed idempotente, abrir/listar/resolver incidentes, filtros de status e violações de `CHECK`; os testes existentes das tools MUST passar a rodar sobre `SqliteOpsStore(":memory:")`.

### Key Entities

- **Service**: serviço monitorado (id/slug, nome, tier ∈ {`critical`, `high`, `medium`, `low`} — campo novo de domínio fechado).
- **Alert**: alerta de monitoramento (id, serviceId, description, severity, status firing/resolved, createdAt).
- **Incident**: incidente de produção (id, title, serviceId, severity, status open/resolved, createdAt, resolvedAt anulável, summary anulável).
- **Runbook**: procedimento operacional associado a um serviço (id, serviceId, título, lista ordenada de passos estruturados); um serviço pode ter vários runbooks — entidade nova.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Reiniciar o processo preserva 100% dos incidentes e alertas persistidos, verificável por listagem após restart.
- **SC-002**: Rodar o seed N vezes produz sempre o mesmo estado: 5 serviços, 6 alertas e 3 runbooks, sem duplicatas.
- **SC-003**: `npm run typecheck` e `npm test` permanecem verdes, com os testes de store e tools executando sobre o store real em `:memory:`.
- **SC-004**: 100% das queries passam por prepared statements — nenhuma string de SQL concatenada com valores no código do store.
- **SC-005**: O agente responde corretamente, via tools, a perguntas sobre incidentes abertos/resolvidos e ao pedido de runbook de um serviço, nos cenários do bench.

## Assumptions

- `node:sqlite` (`DatabaseSync`) do Node.js 22 LTS é suficiente — sem ORM nem driver nativo externo.
- `tier` dos serviços usa os mesmos rótulos de severity (`critical`, `high`, `medium`, `low`) — confirmado em clarificação.
- A entidade `Runbook` é nova: associa um serviço a passos estruturados e ordenados consultáveis pelo agente; múltiplos runbooks por serviço — confirmado em clarificação.
- `summary` em `incidents` é texto livre, obrigatório na resolução via `resolve_incident`; anulável apenas para incidentes `open` — confirmado em clarificação.
- Concorrência multi-processo sobre o mesmo arquivo está fora de escopo; a serialização das tools já existente continua valendo.
- "6 regras" = checklist de boas práticas de descrição de tools (nome claro, quando usar, campos descritos, enums, defaults, retorno e divisão de responsabilidades) — confirmado em clarificação.
