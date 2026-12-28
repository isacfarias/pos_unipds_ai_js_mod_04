import { tool, type DynamicStructuredTool } from "@langchain/core/tools";
import { z } from "zod";

import type { OperationalService } from "../services/operational-service.js";
import {
  fetchProviderStatus,
  providerSchema,
  type ProviderFetch,
} from "./provider-status.js";
import {
  alertStatusSchema,
  incidentStatusFilterSchema,
  severitySchema,
  serviceIdSchema,
  type Alert,
  type Incident,
  type Runbook,
} from "../models/entities.js";

// Tools LangChain (contracts §3): validação Zod strict na borda, chamam
// OperationalService — nunca tocam Maps/SQLite nem configuram modelo no import.
// Descrições seguem as 6 regras: nome claro, quando usar, .describe() em cada
// campo, enums explícitos, defaults documentados e retorno esperado.

export const listAlertsInputSchema = z.strictObject({
  status: alertStatusSchema.describe(
    "Status dos alertas a listar: 'firing' (disparando agora) ou 'resolved' (já normalizados). Obrigatório.",
  ),
});

export const listIncidentsInputSchema = z.strictObject({
  status: incidentStatusFilterSchema
    .default("open")
    .describe(
      "Filtro de status: 'open' (padrão — incidentes em aberto), 'resolved' (histórico de resolvidos) ou 'all' (todos).",
    ),
});

export const openIncidentToolInputSchema = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe("Título curto e descritivo do incidente (1–200 caracteres)."),
  service: serviceIdSchema.describe(
    "Slug do serviço afetado (ex.: 'payments', 'auth'). Deve existir no catálogo.",
  ),
  severity: severitySchema.describe(
    "Severidade do incidente: 'low', 'medium', 'high' ou 'critical'.",
  ),
});

export const resolveIncidentInputSchema = z.strictObject({
  id: z.uuid().describe("UUID do incidente aberto a resolver."),
  summary: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .describe(
      "Resumo obrigatório da resolução: o que foi feito para mitigar/corrigir (1–1000 caracteres).",
    ),
});

export const consultarRunbookInputSchema = z.strictObject({
  service: serviceIdSchema.describe(
    "Slug do serviço cujo runbook se deseja consultar (ex.: 'payments', 'auth').",
  ),
});

export const checkProviderStatusInputSchema = z.strictObject({
  provider: providerSchema
    .default("github")
    .describe(
      "Provedor a consultar na status page pública: 'github' (padrão) ou 'cloudflare'.",
    ),
});

export const OPS_TOOL_SCHEMAS = {
  list_alerts: listAlertsInputSchema,
  list_incidents: listIncidentsInputSchema,
  open_incident: openIncidentToolInputSchema,
  resolve_incident: resolveIncidentInputSchema,
  consultar_runbook: consultarRunbookInputSchema,
  check_provider_status: checkProviderStatusInputSchema,
} as const;

export type OpsToolName = keyof typeof OPS_TOOL_SCHEMAS;

export const OPS_TOOL_NAMES = Object.keys(OPS_TOOL_SCHEMAS) as OpsToolName[];

// DTOs públicos do contrato: "service" é o ID/slug do serviço.
export interface AlertDTO {
  id: string;
  service: string;
  description: string;
  severity: Alert["severity"];
  status: Alert["status"];
}

export interface IncidentDTO {
  id: string;
  title: string;
  service: string;
  severity: Incident["severity"];
  status: Incident["status"];
  createdAt: string;
  resolvedAt: string | null;
  summary: string | null;
}

export interface RunbookDTO {
  id: string;
  service: string;
  title: string;
  steps: string[];
}

const toAlertDTO = (alert: Alert): AlertDTO => ({
  id: alert.id,
  service: alert.serviceId,
  description: alert.description,
  severity: alert.severity,
  status: alert.status,
});

const toIncidentDTO = (incident: Incident): IncidentDTO => ({
  id: incident.id,
  title: incident.title,
  service: incident.serviceId,
  severity: incident.severity,
  status: incident.status,
  createdAt: incident.createdAt,
  resolvedAt: incident.resolvedAt,
  summary: incident.summary,
});

const toRunbookDTO = (runbook: Runbook): RunbookDTO => ({
  id: runbook.id,
  service: runbook.serviceId,
  title: runbook.title,
  steps: runbook.steps,
});

// Serializa chamadas: mesmo que o provedor emita múltiplos tool_calls,
// a execução passa por uma fila de concorrência 1 por conjunto de tools.
export interface OpsToolsDeps {
  providerFetch?: ProviderFetch; // injetável: testes usam fake (spec 005)
}

export function createOpsTools(
  service: OperationalService,
  deps: OpsToolsDeps = {},
): DynamicStructuredTool[] {
  let queue: Promise<unknown> = Promise.resolve();
  const serialize =
    <A, R>(fn: (input: A) => Promise<R>) =>
    (input: A): Promise<R> => {
      const run = queue.then(() => fn(input));
      queue = run.catch(() => {});
      return run;
    };

  const listAlerts = tool(
    serialize(async (input: z.infer<typeof listAlertsInputSchema>) =>
      JSON.stringify({
        alerts: (await service.listAlerts(input.status)).map(toAlertDTO),
      }),
    ),
    {
      name: "list_alerts",
      description:
        "Lista alertas de monitoramento filtrados por status ('firing' ou 'resolved'). Use quando o plantonista perguntar o que está disparando, o estado dos serviços ou como está o plantão. Retorna { alerts } ordenadas por id. Somente leitura: não lista incidentes (use list_incidents) nem abre chamados (use open_incident).",
      schema: listAlertsInputSchema,
    },
  );

  const listIncidents = tool(
    serialize(async (input: z.infer<typeof listIncidentsInputSchema>) =>
      JSON.stringify({
        incidents: (await service.listIncidents(input.status)).map(toIncidentDTO),
      }),
    ),
    {
      name: "list_incidents",
      description:
        "Lista incidentes de produção registrados, filtrados por status. Use quando o plantonista perguntar quais incidentes estão abertos (default 'open'), o histórico de resolvidos ('resolved') ou todos ('all'). Retorna { incidents } com id, título, serviço, severidade, datas e summary. Somente leitura: para registrar um incidente novo use open_incident; para concluir um existente use resolve_incident.",
      schema: listIncidentsInputSchema,
    },
  );

  const openIncident = tool(
    serialize(async (input: z.infer<typeof openIncidentToolInputSchema>) =>
      JSON.stringify({
        incident: toIncidentDTO(
          await service.openIncident({
            title: input.title,
            serviceId: input.service,
            severity: input.severity,
          }),
        ),
      }),
    ),
    {
      name: "open_incident",
      description:
        "Abre um incidente de produção NOVO para um serviço existente, com título e severidade informados. Use apenas quando o plantonista pedir para registrar/escalar um problema — nunca para consultar incidentes (use list_incidents) nem para encerrá-los (use resolve_incident). Retorna { incident } criado com status 'open'.",
      schema: openIncidentToolInputSchema,
    },
  );

  const resolveIncident = tool(
    serialize(async (input: z.infer<typeof resolveIncidentInputSchema>) =>
      JSON.stringify({
        incident: toIncidentDTO(
          await service.resolveIncident(input.id, input.summary),
        ),
      }),
    ),
    {
      name: "resolve_incident",
      description:
        "Conclui um incidente aberto pelo UUID, registrando o resumo obrigatório da resolução (o que foi feito). Use quando o plantonista confirmar que o problema foi mitigado/corrigido — nunca para abrir (open_incident) ou consultar (list_incidents). Idempotente: incidente já resolvido retorna o registro original. Retorna { incident } com status 'resolved', resolvedAt e summary preenchidos.",
      schema: resolveIncidentInputSchema,
    },
  );

  const consultarRunbook = tool(
    serialize(async (input: z.infer<typeof consultarRunbookInputSchema>) => {
      const runbooks = await service.listRunbooks(input.service);
      return JSON.stringify(
        runbooks.length === 0
          ? { runbooks: [], message: `nenhum runbook cadastrado para ${input.service}` }
          : { runbooks: runbooks.map(toRunbookDTO) },
      );
    }),
    {
      name: "consultar_runbook",
      description:
        "Consulta os runbooks (procedimentos operacionais com passos ordenados) de um serviço. Use quando o plantonista pedir como agir diante de um alerta ou incidente em um serviço específico. Retorna { runbooks } com título e passos; lista vazia com mensagem quando o serviço não tem runbook. Somente leitura.",
      schema: consultarRunbookInputSchema,
    },
  );

  const checkProviderStatus = tool(
    serialize(async (input: z.infer<typeof checkProviderStatusInputSchema>) =>
      fetchProviderStatus(input.provider, deps.providerFetch ?? fetch),
    ),
    {
      name: "check_provider_status",
      description:
        "Consulta a status page pública de um provedor externo (GitHub ou Cloudflare). Use quando houver suspeita de problema externo — para responder 'é o nosso serviço ou o do provedor?' ou verificar se uma dependência está fora do ar. Retorna uma linha 'provider: indicator — description' (ex.: 'github: none — All Systems Operational'); em falha de consulta retorna mensagem legível 'provider status indisponível: motivo' — nunca lança exceção. Não consulta alertas internos (use list_alerts) nem incidentes (use list_incidents).",
      schema: checkProviderStatusInputSchema,
    },
  );

  return [
    listAlerts,
    listIncidents,
    openIncident,
    resolveIncident,
    consultarRunbook,
    checkProviderStatus,
  ];
}
