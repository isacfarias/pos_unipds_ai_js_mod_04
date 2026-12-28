import { createChatServer } from "./server.js";
import { opsPilotDbPath } from "../config/env.js";
import { freshFixtures } from "../seed/fixtures.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";

// Entrypoint do servidor (spec 004 FR-007): SqliteOpsStore persistente
// (OPSPILOT_DB ou ./data/opspilot.db), semeado idempotentemente por processo.

const port = Number(process.env.PORT ?? 3000);

const store = new SqliteOpsStore(opsPilotDbPath());
await store.applyFixtures(freshFixtures());

const app = createChatServer({ store });
app.listen(port, () => {
  console.log(`ops-pilot http listening on :${port}`);
  console.log(`storage=sqlite path=${opsPilotDbPath()}`);
});
