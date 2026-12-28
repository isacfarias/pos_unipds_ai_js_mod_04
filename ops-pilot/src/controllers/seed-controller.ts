import { opsPilotDbPath } from "../config/env.js";
import { sanitizeError } from "../domain/errors.js";
import { SeedService } from "../services/seed-service.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";

// Controller fino do seed standalone (contracts §6): aplica as fixtures no
// SQLite de OPSPILOT_DB (default ./data/opspilot.db) e imprime contagens.
// Idempotente: reexecução não duplica nem diverge dados.

export interface SeedControllerDeps {
  print?: (line: string) => void;
  dbPath?: string;
}

export async function runSeed(
  deps: SeedControllerDeps = {},
): Promise<number> {
  const print = deps.print ?? ((line: string) => console.log(line));
  const dbPath = deps.dbPath ?? opsPilotDbPath();
  try {
    const store = new SqliteOpsStore(dbPath);
    const report = await new SeedService(store).seed();
    store.close();
    print(`seed storage=sqlite path=${dbPath}`);
    print(
      `services=${report.services} alerts=${report.alerts} incidents=${report.incidents} runbooks=${report.runbooks}`,
    );
    print(`alerts firing=${report.firing} resolved=${report.resolved}`);
    print(
      `inserted services=${report.insertedServices} alerts=${report.insertedAlerts} runbooks=${report.insertedRunbooks}`,
    );
    return 0;
  } catch (error) {
    const safe = sanitizeError(error);
    print(`seed failed: ${safe.code} ${safe.message}`);
    return 1;
  }
}
