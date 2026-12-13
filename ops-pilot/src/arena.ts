import { runArena } from "./controllers/arena-controller.js";

// Composition root da arena: `npm run arena -- "input" [--strategies ...]
// [--max-iterations N]`. Lazy — nada toca OpenRouter antes do parsing.
process.exitCode = await runArena(process.argv.slice(2));
