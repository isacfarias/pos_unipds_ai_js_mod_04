import { freshFixtures } from "../seed/fixtures.js";
import type { StorePort } from "../models/store.js";

// SeedService (US4): valida e publica as fixtures canônicas via StorePort
// (applyFixtures é atômico — conflito sem alteração parcial) e reporta as
// contagens resultantes. Idempotente na mesma instância; nunca remove dados.

export interface SeedReport {
  services: number;
  alerts: number;
  firing: number;
  resolved: number;
  incidents: number;
  runbooks: number;
  insertedServices: number;
  insertedAlerts: number;
  insertedRunbooks: number;
}

export class SeedService {
  constructor(private readonly store: StorePort) {}

  private async countRunbooks(): Promise<number> {
    const services = await this.store.listServices();
    const counts = await Promise.all(
      services.map((service) => this.store.listRunbooks(service.id)),
    );
    return counts.reduce((total, runbooks) => total + runbooks.length, 0);
  }

  async seed(): Promise<SeedReport> {
    const beforeServices = (await this.store.listServices()).length;
    const beforeAlerts = (await this.store.listAlerts()).length;
    const beforeRunbooks = await this.countRunbooks();

    await this.store.applyFixtures(freshFixtures());

    const [services, alerts, incidents] = await Promise.all([
      this.store.listServices(),
      this.store.listAlerts(),
      this.store.listIncidents("all"),
    ]);
    const runbooks = await this.countRunbooks();
    return {
      services: services.length,
      alerts: alerts.length,
      firing: alerts.filter((a) => a.status === "firing").length,
      resolved: alerts.filter((a) => a.status === "resolved").length,
      incidents: incidents.length,
      runbooks,
      insertedServices: services.length - beforeServices,
      insertedAlerts: alerts.length - beforeAlerts,
      insertedRunbooks: runbooks - beforeRunbooks,
    };
  }
}
