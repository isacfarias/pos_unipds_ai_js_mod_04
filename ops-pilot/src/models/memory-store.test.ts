import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  IncidentNotFoundError,
  SeedConflictError,
  ServiceNotFoundError,
  StoreError,
} from "../domain/errors.js";
import { freshFixtures } from "../seed/fixtures.js";
import { sequentialUuids } from "../testing/fake-model.js";
import type { Incident } from "./entities.js";
import { MemoryStore } from "./memory-store.js";

const nextId = sequentialUuids();
const openIncident = (overrides: Partial<Incident> = {}): Incident => ({
  id: nextId(),
  title: "Investigar falha",
  serviceId: "api-gateway",
  severity: "high",
  status: "open",
  createdAt: "2026-02-01T00:00:00.000Z",
  resolvedAt: null,
  summary: null,
  ...overrides,
});

async function seededStore(): Promise<MemoryStore> {
  const store = new MemoryStore();
  await store.applyFixtures(freshFixtures());
  return store;
}

describe("MemoryStore — consultas ordenadas e cópias defensivas (US1)", () => {
  it("lista alertas por status, ordenados por id, 3 firing / 3 resolved", async () => {
    const store = await seededStore();
    const firing = await store.listAlerts("firing");
    const resolved = await store.listAlerts("resolved");
    assert.deepEqual(
      firing.map((a) => a.id),
      ["alert-001", "alert-002", "alert-003"],
    );
    assert.deepEqual(
      resolved.map((a) => a.id),
      ["alert-004", "alert-005", "alert-006"],
    );
  });

  it("devolve cópias: mutar saída não altera o store", async () => {
    const store = await seededStore();
    const [alert] = await store.listAlerts("firing");
    alert.status = "resolved";
    alert.description = "adulterado";
    const fresh = await store.listAlerts("firing");
    assert.equal(fresh.length, 3);
    assert.equal(fresh[0].status, "firing");
  });

  it("copia a entrada: mutar argumento após create não altera o registro", async () => {
    const store = await seededStore();
    const input = openIncident();
    const created = await store.createIncident(input);
    input.title = "adulterado";
    input.status = "resolved";
    const fetched = await store.getIncident(created.id);
    assert.equal(fetched?.title, "Investigar falha");
    assert.equal(fetched?.status, "open");
  });

  it("instâncias são independentes", async () => {
    const a = await seededStore();
    const b = await seededStore();
    await a.createIncident(openIncident());
    assert.equal((await a.listIncidents()).length, 1);
    assert.equal((await b.listIncidents()).length, 0);
  });
});

describe("MemoryStore — incidentes e transições (US1)", () => {
  it("rejeita serviço inexistente e id duplicado sem mutação parcial", async () => {
    const store = await seededStore();
    await assert.rejects(
      () => store.createIncident(openIncident({ serviceId: "nope" })),
      ServiceNotFoundError,
    );
    const incident = openIncident();
    await store.createIncident(incident);
    await assert.rejects(() => store.createIncident(incident), StoreError);
    assert.equal((await store.listIncidents()).length, 1);
  });

  it("resolve open→resolved e é idempotente preservando resolvedAt", async () => {
    const store = await seededStore();
    const incident = await store.createIncident(openIncident());
    const resolved = await store.resolveIncident(
      incident.id,
      "2026-02-01T01:00:00.000Z",
      "causa raiz corrigida",
    );
    assert.equal(resolved.status, "resolved");
    assert.equal(resolved.resolvedAt, "2026-02-01T01:00:00.000Z");
    assert.equal(resolved.summary, "causa raiz corrigida");

    const again = await store.resolveIncident(
      incident.id,
      "2026-02-02T00:00:00.000Z",
      "outro resumo",
    );
    assert.equal(again.resolvedAt, "2026-02-01T01:00:00.000Z");
    assert.equal(again.summary, "causa raiz corrigida");
  });

  it("id inexistente lança IncidentNotFoundError", async () => {
    const store = await seededStore();
    await assert.rejects(
      () =>
        store.resolveIncident(
          "550e8400-e29b-41d4-a716-446655440000",
          "2026-02-01T00:00:00.000Z",
          "x",
        ),
      IncidentNotFoundError,
    );
  });
});

describe("MemoryStore — applyFixtures atômico (StorePort)", () => {
  it("é idempotente na mesma instância e preserva incidentes", async () => {
    const store = await seededStore();
    const incident = await store.createIncident(openIncident());
    await store.applyFixtures(freshFixtures());
    assert.equal((await store.listServices()).length, 5);
    assert.equal((await store.listAlerts()).length, 6);
    assert.equal((await store.getIncident(incident.id))?.status, "open");
  });

  it("rejeita ID com conteúdo divergente sem alteração parcial", async () => {
    const store = await seededStore();
    const fixtures = freshFixtures();
    const alerts = fixtures.alerts.map((a) => ({ ...a }));
    alerts[1].status = "resolved";
    alerts[5].id = "alert-999";
    await assert.rejects(
      () => store.applyFixtures({ ...fixtures, alerts }),
      SeedConflictError,
    );
    // alert-999 nunca foi inserido: lote não aplicado parcialmente.
    assert.equal((await store.listAlerts()).length, 6);
    assert.equal((await store.listAlerts("resolved")).length, 3);
  });

  it("rejeita nome de serviço pertencente a outro ID", async () => {
    const store = await seededStore();
    const fixtures = freshFixtures();
    const services = fixtures.services.map((s) => ({ ...s }));
    services[0] = { id: "novo-servico", name: "Payments", tier: "low" };
    await assert.rejects(
      () => store.applyFixtures({ ...fixtures, services }),
      SeedConflictError,
    );
    assert.equal((await store.listServices()).length, 5);
  });

  it("rejeita duplicata dentro do próprio lote e alerta sem serviço", async () => {
    const store = new MemoryStore();
    const fixtures = freshFixtures();
    const services = fixtures.services.map((s) => ({ ...s }));
    services.push({ id: "auth", name: "Auth duplicado", tier: "low" });
    await assert.rejects(
      () => store.applyFixtures({ ...fixtures, services }),
      SeedConflictError,
    );
    assert.equal((await store.listServices()).length, 0);

    const orfao = freshFixtures();
    const alerts = orfao.alerts.map((a) => ({ ...a }));
    alerts[0].serviceId = "inexistente";
    await assert.rejects(
      () => store.applyFixtures({ ...orfao, alerts }),
      SeedConflictError,
    );
    assert.equal((await store.listAlerts()).length, 0);
  });
});
