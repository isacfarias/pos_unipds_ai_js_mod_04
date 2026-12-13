import { IncidentNotFoundError, SeedConflictError, ServiceNotFoundError, StoreError } from "../domain/errors.js";
import {
  alertSchema,
  incidentSchema,
  serviceSchema,
  type Alert,
  type AlertStatus,
  type Incident,
  type Service,
} from "./entities.js";
import type { SeedFixtures, StorePort } from "./store.js";

// Runtime inicial volátil (data-model.md: fase em memória). Maps privados,
// cópias defensivas de entrada/saída, sem singleton/disco/persistência.

const clone = <T>(value: T): T => structuredClone(value);

export class MemoryStore implements StorePort {
  private readonly services = new Map<string, Service>();
  private readonly serviceNames = new Map<string, string>(); // name → serviceId
  private readonly alerts = new Map<string, Alert>();
  private readonly incidents = new Map<string, Incident>();

  async listServices(): Promise<Service[]> {
    return [...this.services.values()]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(clone);
  }

  async listAlerts(status?: AlertStatus): Promise<Alert[]> {
    return [...this.alerts.values()]
      .filter((alert) => status === undefined || alert.status === status)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(clone);
  }

  async listIncidents(): Promise<Incident[]> {
    return [...this.incidents.values()].map(clone);
  }

  async getService(id: string): Promise<Service | undefined> {
    const service = this.services.get(id);
    return service === undefined ? undefined : clone(service);
  }

  async getIncident(id: string): Promise<Incident | undefined> {
    const incident = this.incidents.get(id);
    return incident === undefined ? undefined : clone(incident);
  }

  async createIncident(incident: Incident): Promise<Incident> {
    const parsed = incidentSchema.parse(incident);
    if (!this.services.has(parsed.serviceId)) {
      throw new ServiceNotFoundError(parsed.serviceId);
    }
    if (this.incidents.has(parsed.id)) {
      throw new StoreError(`incident id already exists: ${parsed.id}`);
    }
    const stored = clone(parsed);
    this.incidents.set(stored.id, stored);
    return clone(stored);
  }

  async resolveIncident(id: string, resolvedAt: string): Promise<Incident> {
    const existing = this.incidents.get(id);
    if (!existing) {
      throw new IncidentNotFoundError(id);
    }
    if (existing.status === "resolved") {
      return clone(existing); // idempotente: resolvedAt original é preservado
    }
    const resolved = incidentSchema.parse({
      ...existing,
      status: "resolved",
      resolvedAt,
    });
    this.incidents.set(resolved.id, resolved);
    return clone(resolved);
  }

  async applyFixtures(fixtures: SeedFixtures): Promise<void> {
    // 1) Valida todo o lote antes de publicar qualquer alteração.
    const services = fixtures.services.map((service) => serviceSchema.parse(service));
    const alerts = fixtures.alerts.map((alert) => alertSchema.parse(alert));

    const seenServiceIds = new Set<string>();
    const seenServiceNames = new Set<string>();
    const seenAlertIds = new Set<string>();

    for (const service of services) {
      if (seenServiceIds.has(service.id)) {
        throw new SeedConflictError(`duplicate service id in fixtures: ${service.id}`);
      }
      if (seenServiceNames.has(service.name)) {
        throw new SeedConflictError(`duplicate service name in fixtures: ${service.name}`);
      }
      seenServiceIds.add(service.id);
      seenServiceNames.add(service.name);
    }
    for (const alert of alerts) {
      if (seenAlertIds.has(alert.id)) {
        throw new SeedConflictError(`duplicate alert id in fixtures: ${alert.id}`);
      }
      seenAlertIds.add(alert.id);
    }

    // 2) Conflitos contra o estado existente: mesmo ID com conteúdo
    // divergente, nome de serviço já usado por outro ID, ou alerta que
    // referencia serviço inexistente (no lote ou já armazenado).
    for (const service of services) {
      const existing = this.services.get(service.id);
      if (existing && existing.name !== service.name) {
        throw new SeedConflictError(`service id conflict: ${service.id}`);
      }
      const owner = this.serviceNames.get(service.name);
      if (owner !== undefined && owner !== service.id) {
        throw new SeedConflictError(`service name conflict: ${service.name}`);
      }
    }
    for (const alert of alerts) {
      const existing = this.alerts.get(alert.id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(alert)) {
        throw new SeedConflictError(`alert id conflict: ${alert.id}`);
      }
      if (!seenServiceIds.has(alert.serviceId) && !this.services.has(alert.serviceId)) {
        throw new SeedConflictError(
          `alert ${alert.id} references missing service: ${alert.serviceId}`,
        );
      }
    }

    // 3) Publica somente os faltantes; nunca sobrescreve nem remove nada.
    for (const service of services) {
      if (!this.services.has(service.id)) {
        const stored = clone(service);
        this.services.set(stored.id, stored);
        this.serviceNames.set(stored.name, stored.id);
      }
    }
    for (const alert of alerts) {
      if (!this.alerts.has(alert.id)) {
        this.alerts.set(alert.id, clone(alert));
      }
    }
  }
}
