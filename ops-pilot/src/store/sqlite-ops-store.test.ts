import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import {
  IncidentNotFoundError,
  SeedConflictError,
  ServiceNotFoundError,
  StoreError,
} from "../domain/errors.js";
import { freshFixtures } from "../seed/fixtures.js";
import { SqliteOpsStore } from "./sqlite-ops-store.js";

// Testes sobre ":memory:" (spec FR-012): DDL idempotente, seed, abrir/listar/
// resolver, filtros e CHECKs. Arquivo real apenas no teste de persistência.

const incidentOpen = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  title: "Checkout fora do ar",
  serviceId: "payments",
  severity: "critical" as const,
  status: "open" as const,
  createdAt: "2026-02-01T10:00:00.000Z",
  resolvedAt: null,
  summary: null,
};

describe("SqliteOpsStore — DDL e abertura", () => {
  it("DDL é idempotente: segunda instância no mesmo arquivo reabre sem erro", () => {
    const dir = mkdtempSync(join(tmpdir(), "opspilot-"));
    const dbPath = join(dir, "nested", "opspilot.db");
    const first = new SqliteOpsStore(dbPath);
    first.close();
    const second = new SqliteOpsStore(dbPath);
    second.close();
    assert.ok(existsSync(dbPath));
    rmSync(dir, { recursive: true, force: true });
  });

  it("cria diretório-pai ausente automaticamente", () => {
    const dir = mkdtempSync(join(tmpdir(), "opspilot-"));
    const dbPath = join(dir, "a", "b", "opspilot.db");
    const store = new SqliteOpsStore(dbPath);
    store.close();
    assert.ok(existsSync(dbPath));
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("SqliteOpsStore — seed idempotente", () => {
  it("aplica fixtures do Mercadinho e reaplicar não duplica nem diverge", async () => {
    const store = new SqliteOpsStore(":memory:");
    await store.applyFixtures(freshFixtures());
    await store.applyFixtures(freshFixtures());

    assert.equal((await store.listServices()).length, 5);
    assert.equal((await store.listAlerts()).length, 6);
    assert.equal((await store.listAlerts("firing")).length, 3);
    assert.equal((await store.listAlerts("resolved")).length, 3);
    assert.equal((await store.listRunbooks("payments")).length, 2);
    assert.equal((await store.listRunbooks("auth")).length, 1);
    assert.equal((await store.listRunbooks("orders")).length, 0);
    store.close();
  });

  it("ID existente com conteúdo divergente falha sem escrita parcial", async () => {
    const store = new SqliteOpsStore(":memory:");
    await store.applyFixtures(freshFixtures());
    const divergent = {
      ...freshFixtures(),
      services: freshFixtures().services.map((service, index) =>
        index === 0 ? { ...service, name: "Outro Nome" } : service,
      ),
    };

    await assert.rejects(() => store.applyFixtures(divergent), SeedConflictError);
    assert.equal((await store.getService("api-gateway"))!.name, "API Gateway");
    store.close();
  });

  it("alerta ou runbook referenciando serviço ausente gera SeedConflictError", async () => {
    const store = new SqliteOpsStore(":memory:");
    const fixtures = {
      ...freshFixtures(),
      alerts: freshFixtures().alerts.map((alert, index) =>
        index === 0 ? { ...alert, serviceId: "fantasma" } : alert,
      ),
    };
    await assert.rejects(() => store.applyFixtures(fixtures), SeedConflictError);

    const fixtures2 = {
      ...freshFixtures(),
      runbooks: freshFixtures().runbooks.map((runbook, index) =>
        index === 0 ? { ...runbook, serviceId: "fantasma" } : runbook,
      ),
    };
    await assert.rejects(() => store.applyFixtures(fixtures2), SeedConflictError);
    assert.equal((await store.listServices()).length, 0);
    store.close();
  });
});

describe("SqliteOpsStore — incidentes", () => {
  async function seeded() {
    const store = new SqliteOpsStore(":memory:");
    await store.applyFixtures(freshFixtures());
    return store;
  }

  it("abre, lista por status e resolve com summary", async () => {
    const store = await seeded();
    await store.createIncident(incidentOpen);
    assert.equal((await store.listIncidents()).length, 1);
    assert.equal((await store.listIncidents("open")).length, 1);
    assert.equal((await store.listIncidents("resolved")).length, 0);

    const resolved = await store.resolveIncident(
      incidentOpen.id,
      "2026-02-01T11:00:00.000Z",
      "pool de conexões reiniciado",
    );
    assert.equal(resolved.status, "resolved");
    assert.equal(resolved.resolvedAt, "2026-02-01T11:00:00.000Z");
    assert.equal(resolved.summary, "pool de conexões reiniciado");

    assert.equal((await store.listIncidents("open")).length, 0);
    assert.equal((await store.listIncidents("resolved")).length, 1);
    assert.equal((await store.listIncidents("all")).length, 1);
    store.close();
  });

  it("resolução repetida é idempotente e preserva resolvedAt/summary", async () => {
    const store = await seeded();
    await store.createIncident(incidentOpen);
    await store.resolveIncident(
      incidentOpen.id,
      "2026-02-01T11:00:00.000Z",
      "resumo original",
    );
    const again = await store.resolveIncident(
      incidentOpen.id,
      "2026-02-02T00:00:00.000Z",
      "resumo diferente",
    );
    assert.equal(again.resolvedAt, "2026-02-01T11:00:00.000Z");
    assert.equal(again.summary, "resumo original");
    store.close();
  });

  it("resolve de id inexistente lança IncidentNotFoundError", async () => {
    const store = await seeded();
    await assert.rejects(
      () =>
        store.resolveIncident(
          "550e8400-e29b-41d4-a716-446655440000",
          "2026-02-01T11:00:00.000Z",
          "x",
        ),
      IncidentNotFoundError,
    );
    store.close();
  });

  it("createIncident em serviço inexistente lança ServiceNotFoundError", async () => {
    const store = await seeded();
    await assert.rejects(
      () => store.createIncident({ ...incidentOpen, serviceId: "fantasma" }),
      ServiceNotFoundError,
    );
    store.close();
  });
});

describe("SqliteOpsStore — CHECKs e integridade", () => {
  it("CHECK de status/severity rejeita valores fora do domínio no nível do schema", async () => {
    const store = new SqliteOpsStore(":memory:");
    await store.applyFixtures(freshFixtures());
    await assert.rejects(() =>
      store.createIncident({
        ...incidentOpen,
        severity: "urgent" as "low",
      }),
    );
    await assert.rejects(() =>
      store.createIncident({
        ...incidentOpen,
        status: "resolved",
        resolvedAt: null,
        summary: null,
      }),
    );
    store.close();
  });

  it("CHECK cross-field impede update inconsistente direto no banco", async () => {
    const store = new SqliteOpsStore(":memory:");
    await store.applyFixtures(freshFixtures());
    await store.createIncident(incidentOpen);
    // Força bypass do schema Zod: UPDATE direto resolved sem summary viola CHECK.
    assert.throws(() =>
      (store as unknown as { db: { exec(sql: string): void } }).db.exec(
        `UPDATE incidents SET status = 'resolved', resolved_at = '2026-02-01T11:00:00.000Z' WHERE id = '${incidentOpen.id}'`,
      ),
    );
    store.close();
  });

  it("fixture com tier inválido é rejeitado pelo schema antes do banco", async () => {
    const store = new SqliteOpsStore(":memory:");
    const fixtures = {
      ...freshFixtures(),
      services: freshFixtures().services.map((service, index) =>
        index === 0 ? { ...service, tier: "gold" as "low" } : service,
      ),
    };
    await assert.rejects(() => store.applyFixtures(fixtures));
    store.close();
  });
});

describe("SqliteOpsStore — persistência entre processos", () => {
  it("dados sobrevivem a close + reopen no mesmo arquivo", async () => {
    const dir = mkdtempSync(join(tmpdir(), "opspilot-"));
    after(() => rmSync(dir, { recursive: true, force: true }));
    const dbPath = join(dir, "opspilot.db");

    const first = new SqliteOpsStore(dbPath);
    await first.applyFixtures(freshFixtures());
    await first.createIncident(incidentOpen);
    first.close();

    const second = new SqliteOpsStore(dbPath);
    assert.equal((await second.listIncidents("open")).length, 1);
    assert.equal((await second.listServices()).length, 5);
    second.close();
  });

  it("runbook retorna passos ordenados", async () => {
    const store = new SqliteOpsStore(":memory:");
    await store.applyFixtures(freshFixtures());
    const [runbook] = await store.listRunbooks("auth");
    assert.equal(runbook.id, "runbook-auth");
    assert.ok(runbook.steps.length > 1);
    assert.match(runbook.steps[0], /brute force|aumento/);
    store.close();
  });

  it("erro de banco propaga como StoreError", async () => {
    const store = new SqliteOpsStore(":memory:");
    store.close();
    await assert.rejects(() => store.listServices(), StoreError);
  });
});
