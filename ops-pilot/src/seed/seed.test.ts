import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, it } from "node:test";

import { runSeed } from "../controllers/seed-controller.js";
import { SeedConflictError } from "../domain/errors.js";
import { MemoryStore } from "../models/memory-store.js";
import { SeedService } from "../services/seed-service.js";
import { fixedClock, sequentialUuids } from "../testing/fake-model.js";
import { OperationalService } from "../services/operational-service.js";
import { freshFixtures, SEED_FIXTURES } from "./fixtures.js";

const execFileAsync = promisify(execFile);

// T030/T032 — SeedService com fixtures exatas, idempotência por instância,
// preservação de incidentes, conflito atômico e subprocesso sem segredos.

describe("SeedService", () => {
  it("semeia as fixtures canônicas e reporta contagens", async () => {
    const store = new MemoryStore();
    const report = await new SeedService(store).seed();

    assert.deepEqual(
      { services: report.services, alerts: report.alerts, incidents: report.incidents },
      { services: 5, alerts: 6, incidents: 0 },
    );
    assert.deepEqual(
      { firing: report.firing, resolved: report.resolved },
      { firing: 3, resolved: 3 },
    );
    assert.equal(report.insertedServices, 5);
    assert.equal(report.insertedAlerts, 6);

    const services = await store.listServices();
    assert.deepEqual(
      services.map((s) => s.id),
      SEED_FIXTURES.services.map((s) => s.id).sort(),
    );
  });

  it("idempotente na mesma instância: segunda execução não duplica", async () => {
    const store = new MemoryStore();
    const seed = new SeedService(store);
    await seed.seed();
    const report = await seed.seed();
    assert.equal(report.services, 5);
    assert.equal(report.alerts, 6);
    assert.equal(report.insertedServices, 0);
    assert.equal(report.insertedAlerts, 0);
  });

  it("repetição preserva incidentes criados depois do seed", async () => {
    const store = new MemoryStore();
    const seed = new SeedService(store);
    await seed.seed();
    const service = new OperationalService(store, {
      createId: sequentialUuids(),
      now: fixedClock(),
    });
    await service.openIncident({ title: "x", serviceId: "auth", severity: "low" });

    const report = await seed.seed();
    assert.equal(report.incidents, 1);
    assert.equal(report.alerts, 6);
  });

  it("conflito de fixture → SEED_CONFLICT sem alteração parcial", async () => {
    const store = new MemoryStore();
    await new SeedService(store).seed();
    const base = freshFixtures();
    const divergent = {
      services: base.services,
      alerts: [
        { ...base.alerts[0], description: "mudou" },
        ...base.alerts.slice(1),
        {
          id: "alert-999",
          serviceId: "auth",
          description: "novo",
          severity: "low" as const,
          status: "firing" as const,
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    };

    await assert.rejects(
      () => store.applyFixtures(divergent),
      SeedConflictError,
    );
    assert.equal((await store.listAlerts()).length, 6); // nada inserido
  });
});

describe("seed controller + subprocesso", () => {
  it("imprime contagens e aviso de volatilidade, retornando 0", async () => {
    const lines: string[] = [];
    const code = await runSeed({ print: (line) => lines.push(line) });
    const out = lines.join("\n");
    assert.equal(code, 0);
    assert.match(out, /storage=in-memory volatile=true/);
    assert.match(out, /services=5/);
    assert.match(out, /alerts=6/);
    assert.match(out, /incidents=0/);
    assert.match(out, /firing=3/);
    assert.match(out, /resolved=3/);
    assert.match(out, /volátil|descartados ao encerrar/);
  });

  it("src/seed/run.ts roda sem segredos e sai 0", async () => {
    const { stdout } = await execFileAsync(
      process.execPath,
      ["--import", "tsx", "src/seed/run.ts"],
      { cwd: new URL("../..", import.meta.url).pathname },
    );
    assert.match(stdout, /services=5/);
    assert.match(stdout, /storage=in-memory volatile=true/);
  });
});
