import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DynamicStructuredTool } from "@langchain/core/tools";

import { IncidentNotFoundError, ServiceNotFoundError } from "../domain/errors.js";
import { MemoryStore } from "../models/memory-store.js";
import { freshFixtures } from "../seed/fixtures.js";
import { OperationalService } from "../services/operational-service.js";
import { fixedClock, sequentialUuids } from "../testing/fake-model.js";
import {
  createOpsTools,
  listAlertsInputSchema,
  openIncidentToolInputSchema,
  OPS_TOOL_SCHEMAS,
  resolveIncidentInputSchema,
  type AlertDTO,
  type IncidentDTO,
} from "./tools.js";

async function makeTools() {
  const store = new MemoryStore();
  await store.applyFixtures(freshFixtures());
  const service = new OperationalService(store, {
    createId: sequentialUuids(),
    now: fixedClock(),
  });
  return { tools: createOpsTools(service), store };
}

const toolByName = (tools: DynamicStructuredTool[], name: string) =>
  tools.find((t) => t.name === name)!;

describe("schemas strict das tools (contratos §3)", () => {
  it("rejeita chaves extras e valores fora dos enums", () => {
    assert.throws(() =>
      listAlertsInputSchema.parse({ status: "firing", extra: 1 }),
    );
    assert.throws(() => listAlertsInputSchema.parse({ status: "all" }));
    assert.throws(() =>
      openIncidentToolInputSchema.parse({
        title: "x",
        service: "auth",
        severity: "urgent",
      }),
    );
    assert.throws(() =>
      resolveIncidentInputSchema.parse({ id: "123", foo: true }),
    );
  });

  it("OPS_TOOL_SCHEMAS expõe os três nomes de ferramenta", () => {
    assert.deepEqual(Object.keys(OPS_TOOL_SCHEMAS).sort(), [
      "list_alerts",
      "open_incident",
      "resolve_incident",
    ]);
  });
});

describe("tools sobre OperationalService (US1)", () => {
  it("list_alerts devolve DTO com campo service e lista ordenada", async () => {
    const { tools } = await makeTools();
    const out = JSON.parse(
      (await toolByName(tools, "list_alerts").invoke({ status: "firing" })) as string,
    ) as { alerts: AlertDTO[] };
    assert.equal(out.alerts.length, 3);
    assert.equal(out.alerts[0].service, "api-gateway");
    assert.ok(!("serviceId" in out.alerts[0]));
  });

  it("open_incident mapeia service→serviceId e retorna DTO open", async () => {
    const { tools } = await makeTools();
    const out = JSON.parse(
      (await toolByName(tools, "open_incident").invoke({
        title: "Falha no auth",
        service: "auth",
        severity: "medium",
      })) as string,
    ) as { incident: IncidentDTO };
    assert.equal(out.incident.status, "open");
    assert.equal(out.incident.service, "auth");
    assert.equal(out.incident.resolvedAt, null);
  });

  it("resolve_incident resolve e falha traduzida para ID ausente", async () => {
    const { tools } = await makeTools();
    const open = JSON.parse(
      (await toolByName(tools, "open_incident").invoke({
        title: "fila travada",
        service: "orders",
        severity: "high",
      })) as string,
    ) as { incident: IncidentDTO };

    const resolved = JSON.parse(
      (await toolByName(tools, "resolve_incident").invoke({
        id: open.incident.id,
      })) as string,
    ) as { incident: IncidentDTO };
    assert.equal(resolved.incident.status, "resolved");
    assert.notEqual(resolved.incident.resolvedAt, null);

    await assert.rejects(
      () =>
        toolByName(tools, "resolve_incident").invoke({
          id: "550e8400-e29b-41d4-a716-446655440000",
        }),
      IncidentNotFoundError,
    );
    await assert.rejects(
      () =>
        toolByName(tools, "open_incident").invoke({
          title: "svc fantasma",
          service: "nao-existe",
          severity: "low",
        }),
      ServiceNotFoundError,
    );
  });

  it("erro de schema não produz mutação no store", async () => {
    const { tools, store } = await makeTools();
    await assert.rejects(() =>
      toolByName(tools, "open_incident").invoke({
        title: "x",
        service: "auth",
        severity: "urgent",
        extra: true,
      }),
    );
    assert.equal((await store.listIncidents()).length, 0);
  });
});
