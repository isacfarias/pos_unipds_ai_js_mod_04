import type { Alert, AlertStatus, Incident, IncidentStatusFilter, Runbook, Service } from "./entities.js";

// Contrato assíncrono (data-model.md: StorePort). Sem tipos de driver ou
// detalhes de Maps: services consomem esta porta; CLI/tools nunca tocam
// o store direto.

export interface SeedFixtures {
  readonly services: readonly Service[];
  readonly alerts: readonly Alert[];
  readonly runbooks: readonly Runbook[];
}

export interface StorePort {
  listServices(): Promise<Service[]>;
  listAlerts(status?: AlertStatus): Promise<Alert[]>;
  listIncidents(status?: IncidentStatusFilter): Promise<Incident[]>;
  getService(id: string): Promise<Service | undefined>;
  getIncident(id: string): Promise<Incident | undefined>;
  createIncident(incident: Incident): Promise<Incident>;
  resolveIncident(id: string, resolvedAt: string, summary: string): Promise<Incident>;
  listRunbooks(serviceId: string): Promise<Runbook[]>;

  /**
   * Inserção/verificação atômica de fixtures: valida o lote completo antes de
   * publicar qualquer alteração. IDs existentes com conteúdo idêntico são
   * ignorados; mesmo ID com conteúdo divergente lança SeedConflictError sem
   * deixar alteração parcial. Nunca remove ou sobrescreve registros existentes.
   */
  applyFixtures(fixtures: SeedFixtures): Promise<void>;
}
