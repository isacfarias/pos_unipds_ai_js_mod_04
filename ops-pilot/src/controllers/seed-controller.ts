import { sanitizeError } from "../domain/errors.js";
import { MemoryStore } from "../models/memory-store.js";
import { SeedService } from "../services/seed-service.js";

// Controller fino do seed standalone (contracts §6): monta MemoryStore
// temporário, chama SeedService e imprime contagens + aviso de volatilidade.
// Sem OpenRouter, ambiente ou banco — nada persiste ao fim do processo.

export interface SeedControllerDeps {
  print?: (line: string) => void;
}

export async function runSeed(
  deps: SeedControllerDeps = {},
): Promise<number> {
  const print = deps.print ?? ((line: string) => console.log(line));
  try {
    const store = new MemoryStore();
    const report = await new SeedService(store).seed();
    print("seed storage=in-memory volatile=true");
    print(`services=${report.services} alerts=${report.alerts} incidents=${report.incidents}`);
    print(`alerts firing=${report.firing} resolved=${report.resolved}`);
    print(
      `inserted services=${report.insertedServices} alerts=${report.insertedAlerts}`,
    );
    print(
      "warning: estado volátil — os dados deste processo são descartados ao encerrar e não ficam disponíveis para outro processo.",
    );
    return 0;
  } catch (error) {
    const safe = sanitizeError(error);
    print(`seed failed: ${safe.code} ${safe.message}`);
    return 1;
  }
}
