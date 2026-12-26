import { createChatServer } from "./server.js";
import { MemoryStore } from "../models/memory-store.js";
import { freshFixtures } from "../seed/fixtures.js";

// Entrypoint do servidor (spec FR-009): um MemoryStore semeado por processo,
// compartilhado entre requests — estado volátil, descartado ao encerrar.

const port = Number(process.env.PORT ?? 3000);

const store = new MemoryStore();
await store.applyFixtures(freshFixtures());

const app = createChatServer({ store });
app.listen(port, () => {
  console.log(`ops-pilot http listening on :${port}`);
  console.log(
    "warning: estado volátil — dados descartados ao encerrar o processo",
  );
});
