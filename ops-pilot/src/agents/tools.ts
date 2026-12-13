import { tool, type DynamicStructuredTool } from "@langchain/core/tools";
import { z } from "zod";

import type { OperationalService } from "../services/operational-service.js";
import {
  alertStatusSchema,
  severitySchema,
  serviceIdSchema,
  type Alert,
  type Incident,
} from "../models/entities.js";

// Tools LangChain (contracts §3): validação Zod strict na borda, chamam
// OperationalService — nunca tocam Maps/ORM nem configuram modelo no import.

export const listAlertsInputSchema = z.strictObject({
  status: alertStatusSchema,
});

export const openIncidentToolInputSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  service: serviceIdSchema,
  severity: severitySchema,
});

export const resolveIncidentInputSchema = z.strictObject({
  id: z.uuid(),
});

export const OPS_TOOL_SCHEMAS = {
  list_alerts: listAlertsInputSchema,
  open_incident: openIncidentToolInputSchema,
  resolve_incident: resolveIncidentInputSchema,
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
});

// Serializa chamadas: mesmo que o provedor emita múltiplos tool_calls,
// a execução passa por uma fila de concorrência 1 por conjunto de tools.
export function createOpsTools(
  service: OperationalService,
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
        "Lista alertas de monitoramento por status. Use quando o plantonista perguntar o que está disparando, o estado dos serviços ou como está o plantão.",
      schema: listAlertsInputSchema,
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
        "Abre um incidente de produção para um serviço existente. Retorna o incidente criado com status open.",
      schema: openIncidentToolInputSchema,
    },
  );

  const resolveIncident = tool(
    serialize(async (input: z.infer<typeof resolveIncidentInputSchema>) =>
      JSON.stringify({
        incident: toIncidentDTO(await service.resolveIncident(input.id)),
      }),
    ),
    {
      name: "resolve_incident",
      description:
        "Resolve um incidente aberto pelo id (UUID). Idempotente quando já resolvido.",
      schema: resolveIncidentInputSchema,
    },
  );

  return [listAlerts, openIncident, resolveIncident];
}
