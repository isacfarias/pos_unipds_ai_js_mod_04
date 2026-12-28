import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  IncidentNotFoundError,
  ServiceNotFoundError,
  ValidationError,
} from "../domain/errors.js";
import { freshFixtures } from "../seed/fixtures.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";
import { fixedClock, sequentialUuids } from "../testing/fake-model.js";
import { OperationalService } from "./operational-service.js";

async function makeService(clockIso = "2026-02-01T12:00:00.000Z") {
  const store = new SqliteOpsStore(":memory:");
  await store.applyFixtures(freshFixtures());
  const service = new OperationalService(store, {
    createId: sequentialUuids(),
    now: fixedClock(clockIso),
  });
  return { service, store };
}

describe("OperationalService — abrir incidente (US1)", () => {
  it("abre incidente open com resolvedAt null e timestamps do relógio injetado", async () => {
    const { service } = await makeService();
    const incident = await service.openIncident({
      title: "  Falha no gateway  ",
      serviceId: "api-gateway",
      severity: "high",
    });
    assert.equal(incident.status, "open");
    assert.equal(incident.resolvedAt, null);
    assert.equal(incident.title, "Falha no gateway");
    assert.equal(incident.createdAt, "2026-02-01T12:00:00.000Z");
    assert.match(incident.id, /^[0-9a-f-]{36}$/);
  });

  it("títulos iguais geram IDs distintos", async () => {
    const { service } = await makeService();
    const input = { title: "mesmo título", serviceId: "auth", severity: "low" as const };
    const a = await service.openIncident(input);
    const b = await service.openIncident(input);
    assert.notEqual(a.id, b.id);
  });

  it("rejeita entrada inválida e serviço ausente sem mutação", async () => {
    const { service, store } = await makeService();
    await assert.rejects(
      () => service.openIncident({ title: "", serviceId: "auth", severity: "low" }),
      ValidationError,
    );
    await assert.rejects(
      () =>
        service.openIncident({ title: "ok", serviceId: "fantasma", severity: "low" }),
      ServiceNotFoundError,
    );
    await assert.rejects(
      () =>
        service.openIncident({ title: "ok", serviceId: "auth", severity: "urgent" as "low" }),
      ValidationError,
    );
    assert.equal((await store.listIncidents("all")).length, 0);
  });
});

describe("OperationalService — resolver incidente (US1)", () => {
  it("resolve incidente aberto com summary; resolução repetida preserva resolvedAt", async () => {
    const { service } = await makeService();
    const incident = await service.openIncident({
      title: "pagamentos fora",
      serviceId: "payments",
      severity: "critical",
    });
    const resolved = await service.resolveIncident(incident.id, "gateway reestabelecido");
    assert.equal(resolved.status, "resolved");
    assert.equal(resolved.resolvedAt, "2026-02-01T12:00:00.000Z");
    assert.equal(resolved.summary, "gateway reestabelecido");

    // Resolução repetida preserva o resolvedAt original (idempotente).
    const same = await service.resolveIncident(incident.id, "outro resumo");
    assert.equal(same.status, "resolved");
    assert.equal(same.resolvedAt, "2026-02-01T12:00:00.000Z");
    assert.equal(same.summary, "gateway reestabelecido");
  });

  it("id ausente gera IncidentNotFoundError; id inválido ou summary vazio geram ValidationError", async () => {
    const { service } = await makeService();
    await assert.rejects(
      () => service.resolveIncident("550e8400-e29b-41d4-a716-446655440000", "resumo"),
      IncidentNotFoundError,
    );
    await assert.rejects(
      () => service.resolveIncident("nao-uuid", "resumo"),
      ValidationError,
    );
    await assert.rejects(
      () =>
        service.resolveIncident("550e8400-e29b-41d4-a716-446655440000", "   "),
      ValidationError,
    );
  });

  it("resolver incidente não altera alertas automaticamente", async () => {
    const { service, store } = await makeService();
    const incident = await service.openIncident({
      title: "alerta x",
      serviceId: "payments",
      severity: "high",
    });
    await service.resolveIncident(incident.id, "mitigado");
    const alerts = await store.listAlerts();
    assert.equal(alerts.filter((a) => a.status === "firing").length, 3);
    assert.equal(alerts.filter((a) => a.status === "resolved").length, 3);
  });
});

describe("OperationalService — listIncidents e listRunbooks (004)", () => {
  it("listIncidents aplica default open e valida filtro", async () => {
    const { service } = await makeService();
    await service.openIncident({ title: "a", serviceId: "auth", severity: "low" });
    assert.equal((await service.listIncidents()).length, 1);
    assert.equal((await service.listIncidents("resolved")).length, 0);
    await assert.rejects(
      () => service.listIncidents("firing" as "open"),
      ValidationError,
    );
  });

  it("listRunbooks retorna runbooks do serviço e falha para inexistente", async () => {
    const { service } = await makeService();
    assert.equal((await service.listRunbooks("payments")).length, 2);
    assert.equal((await service.listRunbooks("orders")).length, 0);
    await assert.rejects(
      () => service.listRunbooks("fantasma"),
      ServiceNotFoundError,
    );
  });
});
