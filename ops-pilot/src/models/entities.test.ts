import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  alertSchema,
  alertStatusSchema,
  incidentSchema,
  isoUtcSchema,
  serviceIdSchema,
  serviceSchema,
  severitySchema,
  type Alert,
  type Incident,
  type Service,
} from "./entities.js";

const service: Service = {
  id: "api-gateway",
  name: "API Gateway",
  tier: "high",
};

const alert: Alert = {
  id: "alert-001",
  serviceId: "api-gateway",
  description: "Latência elevada no gateway",
  severity: "high",
  status: "firing",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const openIncident: Incident = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  title: "Investigar latência",
  serviceId: "api-gateway",
  severity: "high",
  status: "open",
  createdAt: "2026-01-01T00:00:00.000Z",
  resolvedAt: null,
  summary: null,
};

describe("serviceSchema (data-model.md: Service)", () => {
  it("aceita serviço válido", () => {
    assert.deepEqual(serviceSchema.parse(service), service);
  });

  it("rejeita id fora do formato slug e fora do limite de 64 chars", () => {
    assert.throws(() => serviceSchema.parse({ ...service, id: "API Gateway" }));
    assert.throws(() => serviceSchema.parse({ ...service, id: "a".repeat(65) }));
    assert.throws(() => serviceSchema.parse({ ...service, id: "-lead" }));
  });

  it("rejeita nome vazio, acima de 120 chars e chaves extras", () => {
    assert.throws(() => serviceSchema.parse({ ...service, name: "" }));
    assert.throws(() => serviceSchema.parse({ ...service, name: "x".repeat(121) }));
    assert.throws(() => serviceSchema.parse({ ...service, extra: true }));
  });
});

describe("alertSchema (data-model.md: Alert)", () => {
  it("aceita alerta válido", () => {
    assert.deepEqual(alertSchema.parse(alert), alert);
  });

  it("rejeita severidade/status fora dos enums e descrição inválida", () => {
    assert.throws(() => severitySchema.parse("urgent"));
    assert.throws(() => alertStatusSchema.parse("muted"));
    assert.throws(() => alertSchema.parse({ ...alert, description: "" }));
    assert.throws(() => alertSchema.parse({ ...alert, description: "d".repeat(1001) }));
    assert.throws(() => alertSchema.parse({ ...alert, severity: "urgent" }));
    assert.throws(() => alertSchema.parse({ ...alert, status: "muted" }));
  });
});

describe("incidentSchema (data-model.md: Incident)", () => {
  it("aceita incidente aberto com resolvedAt nulo", () => {
    assert.deepEqual(incidentSchema.parse(openIncident), openIncident);
  });

  it("aceita incidente resolvido com resolvedAt válido", () => {
    const resolved = {
      ...openIncident,
      status: "resolved" as const,
      resolvedAt: "2026-01-02T00:00:00.000Z",
      summary: "latência normalizada",
    };
    assert.deepEqual(incidentSchema.parse(resolved), resolved);
  });

  it("exige summary quando resolved e proíbe quando open", () => {
    assert.throws(() =>
      incidentSchema.parse({
        ...openIncident,
        status: "resolved",
        resolvedAt: "2026-01-02T00:00:00.000Z",
      }),
    );
    assert.throws(() =>
      incidentSchema.parse({ ...openIncident, summary: "x" }),
    );
  });

  it("exige resolvedAt quando resolved e proíbe quando open", () => {
    assert.throws(() =>
      incidentSchema.parse({ ...openIncident, status: "resolved" }),
    );
    assert.throws(() =>
      incidentSchema.parse({
        ...openIncident,
        resolvedAt: "2026-01-02T00:00:00.000Z",
      }),
    );
  });

  it("rejeita id não-UUID, título inválido e serviço inválido", () => {
    assert.throws(() => incidentSchema.parse({ ...openIncident, id: "abc" }));
    assert.throws(() => incidentSchema.parse({ ...openIncident, title: " " }));
    assert.throws(() =>
      incidentSchema.parse({ ...openIncident, title: "t".repeat(201) }),
    );
    assert.throws(() =>
      incidentSchema.parse({ ...openIncident, serviceId: "Auth" }),
    );
  });
});

describe("isoUtcSchema e serviceIdSchema", () => {
  it("aceita timestamp UTC com Z e milissegundos", () => {
    assert.equal(
      isoUtcSchema.parse("2026-01-01T00:00:00.000Z"),
      "2026-01-01T00:00:00.000Z",
    );
  });

  it("rejeita offset, ausência de Z e data inválida", () => {
    assert.throws(() => isoUtcSchema.parse("2026-01-01T00:00:00+02:00"));
    assert.throws(() => isoUtcSchema.parse("2026-01-01 00:00:00"));
    assert.throws(() => isoUtcSchema.parse("2026-13-40T00:00:00Z"));
  });

  it("aceita slug curto de 1 caractere e rejeita formato inválido", () => {
    assert.equal(serviceIdSchema.parse("a"), "a");
    assert.throws(() => serviceIdSchema.parse("a_b"));
  });
});
