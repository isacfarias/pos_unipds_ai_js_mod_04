import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  IncidentNotFoundError,
  SeedConflictError,
  ServiceNotFoundError,
  StoreError,
} from "../domain/errors.js";
import {
  alertSchema,
  incidentSchema,
  runbookSchema,
  serviceSchema,
  type Alert,
  type AlertStatus,
  type Incident,
  type IncidentStatusFilter,
  type Runbook,
  type Service,
} from "../models/entities.js";
import type { SeedFixtures, StorePort } from "../models/store.js";

// Persistência real (spec 004): node:sqlite DatabaseSync atrás de StorePort.
// DDL idempotente no construtor; toda query via prepared statements — nunca
// SQL concatenado com valores. ":memory:" é exclusivo de testes/bench.

const DDL = `
CREATE TABLE IF NOT EXISTS services (
  id    TEXT PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE,
  tier  TEXT NOT NULL CHECK (tier IN ('critical','high','medium','low'))
);
CREATE TABLE IF NOT EXISTS alerts (
  id          TEXT PRIMARY KEY,
  service_id  TEXT NOT NULL REFERENCES services(id),
  description TEXT NOT NULL,
  severity    TEXT NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  status      TEXT NOT NULL CHECK (status IN ('firing','resolved')),
  created_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS incidents (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  service_id  TEXT NOT NULL REFERENCES services(id),
  severity    TEXT NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  status      TEXT NOT NULL CHECK (status IN ('open','resolved')),
  created_at  TEXT NOT NULL,
  resolved_at TEXT,
  summary     TEXT,
  CHECK ((status = 'resolved') = (resolved_at IS NOT NULL)),
  CHECK ((status = 'resolved') = (summary IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS runbooks (
  id         TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES services(id),
  title      TEXT NOT NULL,
  steps      TEXT NOT NULL CHECK (json_valid(steps))
);
`;

interface ServiceRow {
  id: string;
  name: string;
  tier: string;
}

interface AlertRow {
  id: string;
  service_id: string;
  description: string;
  severity: string;
  status: string;
  created_at: string;
}

interface IncidentRow {
  id: string;
  title: string;
  service_id: string;
  severity: string;
  status: string;
  created_at: string;
  resolved_at: string | null;
  summary: string | null;
}

interface RunbookRow {
  id: string;
  service_id: string;
  title: string;
  steps: string;
}

const toService = (row: ServiceRow): Service =>
  serviceSchema.parse({ id: row.id, name: row.name, tier: row.tier });

const toAlert = (row: AlertRow): Alert =>
  alertSchema.parse({
    id: row.id,
    serviceId: row.service_id,
    description: row.description,
    severity: row.severity,
    status: row.status,
    createdAt: row.created_at,
  });

const toIncident = (row: IncidentRow): Incident =>
  incidentSchema.parse({
    id: row.id,
    title: row.title,
    serviceId: row.service_id,
    severity: row.severity,
    status: row.status,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
    summary: row.summary,
  });

const toRunbook = (row: RunbookRow): Runbook =>
  runbookSchema.parse({
    id: row.id,
    serviceId: row.service_id,
    title: row.title,
    steps: JSON.parse(row.steps),
  });

export class SqliteOpsStore implements StorePort {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") {
      mkdirSync(dirname(path), { recursive: true });
    }
    try {
      this.db = new DatabaseSync(path);
      this.db.exec("PRAGMA foreign_keys = ON");
      this.db.exec(DDL);
    } catch (error) {
      throw new StoreError(
        `failed to open sqlite store: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private storeError(op: string, error: unknown): StoreError {
    return new StoreError(
      `${op}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  async listServices(): Promise<Service[]> {
    try {
      const rows = this.db
        .prepare("SELECT id, name, tier FROM services ORDER BY id")
        .all() as unknown as ServiceRow[];
      return rows.map(toService);
    } catch (error) {
      throw this.storeError("listServices", error);
    }
  }

  async listAlerts(status?: AlertStatus): Promise<Alert[]> {
    try {
      const rows = (
        status === undefined
          ? this.db
              .prepare(
                "SELECT id, service_id, description, severity, status, created_at FROM alerts ORDER BY id",
              )
              .all()
          : this.db
              .prepare(
                "SELECT id, service_id, description, severity, status, created_at FROM alerts WHERE status = ? ORDER BY id",
              )
              .all(status)
      ) as unknown as AlertRow[];
      return rows.map(toAlert);
    } catch (error) {
      throw this.storeError("listAlerts", error);
    }
  }

  async listIncidents(status?: IncidentStatusFilter): Promise<Incident[]> {
    try {
      const rows = (
        status === undefined || status === "all"
          ? this.db
              .prepare(
                "SELECT id, title, service_id, severity, status, created_at, resolved_at, summary FROM incidents ORDER BY created_at",
              )
              .all()
          : this.db
              .prepare(
                "SELECT id, title, service_id, severity, status, created_at, resolved_at, summary FROM incidents WHERE status = ? ORDER BY created_at",
              )
              .all(status)
      ) as unknown as IncidentRow[];
      return rows.map(toIncident);
    } catch (error) {
      throw this.storeError("listIncidents", error);
    }
  }

  async getService(id: string): Promise<Service | undefined> {
    try {
      const row = this.db
        .prepare("SELECT id, name, tier FROM services WHERE id = ?")
        .get(id) as ServiceRow | undefined;
      return row === undefined ? undefined : toService(row);
    } catch (error) {
      throw this.storeError("getService", error);
    }
  }

  async getIncident(id: string): Promise<Incident | undefined> {
    try {
      const row = this.db
        .prepare(
          "SELECT id, title, service_id, severity, status, created_at, resolved_at, summary FROM incidents WHERE id = ?",
        )
        .get(id) as IncidentRow | undefined;
      return row === undefined ? undefined : toIncident(row);
    } catch (error) {
      throw this.storeError("getIncident", error);
    }
  }

  async listRunbooks(serviceId: string): Promise<Runbook[]> {
    try {
      const rows = this.db
        .prepare(
          "SELECT id, service_id, title, steps FROM runbooks WHERE service_id = ? ORDER BY id",
        )
        .all(serviceId) as unknown as RunbookRow[];
      return rows.map(toRunbook);
    } catch (error) {
      throw this.storeError("listRunbooks", error);
    }
  }

  async createIncident(incident: Incident): Promise<Incident> {
    const parsed = incidentSchema.parse(incident);
    if ((await this.getService(parsed.serviceId)) === undefined) {
      throw new ServiceNotFoundError(parsed.serviceId);
    }
    try {
      this.db
        .prepare(
          "INSERT INTO incidents (id, title, service_id, severity, status, created_at, resolved_at, summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          parsed.id,
          parsed.title,
          parsed.serviceId,
          parsed.severity,
          parsed.status,
          parsed.createdAt,
          parsed.resolvedAt,
          parsed.summary,
        );
      return parsed;
    } catch (error) {
      throw this.storeError("createIncident", error);
    }
  }

  async resolveIncident(
    id: string,
    resolvedAt: string,
    summary: string,
  ): Promise<Incident> {
    const existing = await this.getIncident(id);
    if (!existing) {
      throw new IncidentNotFoundError(id);
    }
    if (existing.status === "resolved") {
      return existing; // idempotente: resolvedAt/summary originais preservados
    }
    try {
      this.db
        .prepare(
          "UPDATE incidents SET status = 'resolved', resolved_at = ?, summary = ? WHERE id = ?",
        )
        .run(resolvedAt, summary, id);
    } catch (error) {
      throw this.storeError("resolveIncident", error);
    }
    return (await this.getIncident(id))!;
  }

  async applyFixtures(fixtures: SeedFixtures): Promise<void> {
    // 1) Valida todo o lote com Zod antes de abrir a transação.
    const services = fixtures.services.map((service) => serviceSchema.parse(service));
    const alerts = fixtures.alerts.map((alert) => alertSchema.parse(alert));
    const runbooks = fixtures.runbooks.map((runbook) => runbookSchema.parse(runbook));

    const seenServiceIds = new Set<string>();
    const seenServiceNames = new Set<string>();
    const seenAlertIds = new Set<string>();
    const seenRunbookIds = new Set<string>();
    for (const service of services) {
      if (!seenServiceIds.add(service.id)) {
        throw new SeedConflictError(`duplicate service id in fixtures: ${service.id}`);
      }
      if (!seenServiceNames.add(service.name)) {
        throw new SeedConflictError(`duplicate service name in fixtures: ${service.name}`);
      }
    }
    for (const alert of alerts) {
      if (!seenAlertIds.add(alert.id)) {
        throw new SeedConflictError(`duplicate alert id in fixtures: ${alert.id}`);
      }
    }
    for (const runbook of runbooks) {
      if (!seenRunbookIds.add(runbook.id)) {
        throw new SeedConflictError(`duplicate runbook id in fixtures: ${runbook.id}`);
      }
    }

    // 2) Transação: conflitos abortam sem escrita parcial; só faltantes entram.
    const getServiceRow = this.db.prepare(
      "SELECT id, name, tier FROM services WHERE id = ?",
    );
    const getServiceIdByName = this.db.prepare(
      "SELECT id FROM services WHERE name = ?",
    );
    const getAlertRow = this.db.prepare(
      "SELECT id, service_id, description, severity, status, created_at FROM alerts WHERE id = ?",
    );
    const getRunbookRow = this.db.prepare(
      "SELECT id, service_id, title, steps FROM runbooks WHERE id = ?",
    );
    const insertService = this.db.prepare(
      "INSERT INTO services (id, name, tier) VALUES (?, ?, ?)",
    );
    const insertAlert = this.db.prepare(
      "INSERT INTO alerts (id, service_id, description, severity, status, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    );
    const insertRunbook = this.db.prepare(
      "INSERT INTO runbooks (id, service_id, title, steps) VALUES (?, ?, ?, ?)",
    );
    const serviceExists = this.db.prepare(
      "SELECT 1 AS found FROM services WHERE id = ?",
    );

    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const service of services) {
        const existing = getServiceRow.get(service.id) as ServiceRow | undefined;
        if (existing && JSON.stringify(toService(existing)) !== JSON.stringify(service)) {
          throw new SeedConflictError(`service id conflict: ${service.id}`);
        }
        const owner = getServiceIdByName.get(service.name) as
          | { id: string }
          | undefined;
        if (owner !== undefined && owner.id !== service.id) {
          throw new SeedConflictError(`service name conflict: ${service.name}`);
        }
      }
      for (const alert of alerts) {
        const existing = getAlertRow.get(alert.id) as AlertRow | undefined;
        if (existing && JSON.stringify(toAlert(existing)) !== JSON.stringify(alert)) {
          throw new SeedConflictError(`alert id conflict: ${alert.id}`);
        }
        if (
          !seenServiceIds.has(alert.serviceId) &&
          serviceExists.get(alert.serviceId) === undefined
        ) {
          throw new SeedConflictError(
            `alert ${alert.id} references missing service: ${alert.serviceId}`,
          );
        }
      }
      for (const runbook of runbooks) {
        const existing = getRunbookRow.get(runbook.id) as RunbookRow | undefined;
        if (existing && JSON.stringify(toRunbook(existing)) !== JSON.stringify(runbook)) {
          throw new SeedConflictError(`runbook id conflict: ${runbook.id}`);
        }
        if (
          !seenServiceIds.has(runbook.serviceId) &&
          serviceExists.get(runbook.serviceId) === undefined
        ) {
          throw new SeedConflictError(
            `runbook ${runbook.id} references missing service: ${runbook.serviceId}`,
          );
        }
      }

      for (const service of services) {
        if (getServiceRow.get(service.id) === undefined) {
          insertService.run(service.id, service.name, service.tier);
        }
      }
      for (const alert of alerts) {
        if (getAlertRow.get(alert.id) === undefined) {
          insertAlert.run(
            alert.id,
            alert.serviceId,
            alert.description,
            alert.severity,
            alert.status,
            alert.createdAt,
          );
        }
      }
      for (const runbook of runbooks) {
        if (getRunbookRow.get(runbook.id) === undefined) {
          insertRunbook.run(
            runbook.id,
            runbook.serviceId,
            runbook.title,
            JSON.stringify(runbook.steps),
          );
        }
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }
}
