import { z } from "zod";

import { ServiceNotFoundError, ValidationError } from "../domain/errors.js";
import {
  incidentStatusFilterSchema,
  severitySchema,
  serviceIdSchema,
  type Alert,
  type Incident,
  type Runbook,
  type AlertStatus,
  type IncidentStatusFilter,
} from "../models/entities.js";
import type { StorePort } from "../models/store.js";

// Regras de domínio (data-model.md: Incident, transições). Não conhece HTTP/CLI
// nem detalhes do store; IDs e relógio são injetáveis para testes.

export interface OperationalServiceDeps {
  createId(): string; // UUID gerado ao abrir; injetável nos testes
  now(): Date; // relógio injetável
}

export const openIncidentInputSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  serviceId: serviceIdSchema,
  severity: severitySchema,
});

export const resolveIncidentInputSchema = z.strictObject({
  id: z.uuid(),
  summary: z.string().trim().min(1).max(1000),
});

export type OpenIncidentInput = z.infer<typeof openIncidentInputSchema>;

function firstZodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join("; ");
}

export class OperationalService {
  constructor(
    private readonly store: StorePort,
    private readonly deps: OperationalServiceDeps,
  ) {}

  async listAlerts(status: AlertStatus): Promise<Alert[]> {
    return this.store.listAlerts(status);
  }

  async listIncidents(status: IncidentStatusFilter = "open"): Promise<Incident[]> {
    const parsed = incidentStatusFilterSchema.safeParse(status);
    if (!parsed.success) {
      throw new ValidationError(firstZodMessage(parsed.error));
    }
    return this.store.listIncidents(parsed.data);
  }

  async listRunbooks(serviceId: string): Promise<Runbook[]> {
    const parsed = serviceIdSchema.safeParse(serviceId);
    if (!parsed.success) {
      throw new ValidationError(firstZodMessage(parsed.error));
    }
    const service = await this.store.getService(parsed.data);
    if (!service) {
      throw new ServiceNotFoundError(parsed.data);
    }
    return this.store.listRunbooks(service.id);
  }

  async openIncident(input: OpenIncidentInput): Promise<Incident> {
    const parsed = openIncidentInputSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(firstZodMessage(parsed.error));
    }
    const service = await this.store.getService(parsed.data.serviceId);
    if (!service) {
      throw new ServiceNotFoundError(parsed.data.serviceId);
    }
    return this.store.createIncident({
      id: this.deps.createId(),
      title: parsed.data.title,
      serviceId: service.id,
      severity: parsed.data.severity,
      status: "open",
      createdAt: this.deps.now().toISOString(),
      resolvedAt: null,
      summary: null,
    });
  }

  async resolveIncident(id: string, summary: string): Promise<Incident> {
    const parsed = resolveIncidentInputSchema.safeParse({ id, summary });
    if (!parsed.success) {
      throw new ValidationError(firstZodMessage(parsed.error));
    }
    // resolveIncident do store é idempotente e preserva resolvedAt original.
    return this.store.resolveIncident(
      parsed.data.id,
      this.deps.now().toISOString(),
      parsed.data.summary,
    );
  }
}
