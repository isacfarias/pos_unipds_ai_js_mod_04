import { z } from "zod";

import { ServiceNotFoundError, ValidationError } from "../domain/errors.js";
import {
  severitySchema,
  serviceIdSchema,
  type Alert,
  type Incident,
  type AlertStatus,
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
    });
  }

  async resolveIncident(id: string): Promise<Incident> {
    const parsed = z.uuid().safeParse(id);
    if (!parsed.success) {
      throw new ValidationError("incident id must be a valid UUID");
    }
    // resolveIncident do store é idempotente e preserva resolvedAt original.
    return this.store.resolveIncident(id, this.deps.now().toISOString());
  }
}
