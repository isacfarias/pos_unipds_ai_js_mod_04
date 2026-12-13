import { runSeed } from "../controllers/seed-controller.js";

// Composition root do script standalone `npm run seed` (tsx src/seed/run.ts).
process.exitCode = await runSeed();
