# Contracts: Tools do agente (LangChain `DynamicStructuredTool`)

Todas as tools serializam execução (fila de concorrência 1), validam input com Zod strict e retornam JSON stringificado. Descrições seguem as 6 regras: nome claro, quando usar, `.describe()` em cada campo, enums explícitos, defaults documentados, retorno esperado e divisão de responsabilidades.

## `list_alerts` (inalterada)

- **Quando usar**: plantonista pergunta o que está disparando / estado do plantão.
- **Input**: `{ status: "firing" | "resolved" }` — `.describe()` no campo.
- **Retorna**: `{ alerts: AlertDTO[] }`.

## `list_incidents` (nova)

- **Quando usar**: consultar incidentes registrados — padrão só os abertos; usar `resolved`/`all` para histórico. Não cria nem altera incidentes (isso é `open_incident`/`resolve_incident`).
- **Input**: `{ status?: "open" | "resolved" | "all" }` — default `open`, `.describe()` documentando default e valores.
- **Retorna**: `{ incidents: IncidentDTO[] }` onde `IncidentDTO` ganha `summary: string | null`.

## `open_incident` (revisada)

- **Quando usar**: registrar um incidente NOVO de produção para serviço existente (não para consultar nem para fechar — ver `list_incidents`/`resolve_incident`).
- **Input**: `{ title, service, severity }` — cada campo com `.describe()`; `severity` enum explícito.
- **Retorna**: `{ incident: IncidentDTO }` com `status: "open"`, `resolvedAt: null`, `summary: null`.

## `resolve_incident` (alterada — breaking)

- **Quando usar**: concluir um incidente aberto pelo UUID, registrando o resumo da resolução. Idempotente: já resolvido retorna o registro sem exigir novo summary.
- **Input**: `{ id: string (uuid), summary: string (1–1000) }` — **`summary` novo obrigatório**; `.describe()` em ambos.
- **Retorna**: `{ incident: IncidentDTO }` com `status: "resolved"`, `resolvedAt` e `summary` preenchidos.
- **Erros**: `ValidationError` (id não-UUID ou summary ausente) → mensagem clara; `IncidentNotFoundError` → informa não encontrado.

## `consultar_runbook` (nova)

- **Quando usar**: plantonista pede procedimento/runbook de um serviço para responder a um alerta ou incidente. Somente leitura.
- **Input**: `{ service: string (slug) }` — `.describe()`.
- **Retorna**: `{ runbooks: [{ id, service, title, steps: string[] }] }`; serviço sem runbook → `{ runbooks: [], message: "nenhum runbook cadastrado para <service>" }`; serviço inexistente → `ServiceNotFoundError` traduzido.

## Ordem de aplicação nos agentes

`OPS_TOOL_SCHEMAS` e `OPS_TOOL_NAMES` passam a incluir `list_incidents` e `consultar_runbook`; `createOpsTools` retorna as 5 tools. Nenhuma tool toca o store diretamente — todas passam por `OperationalService`.
