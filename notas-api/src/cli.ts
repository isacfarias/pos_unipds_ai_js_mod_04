import type { Task } from "./domain/task.js";
import {
  createTaskInputSchema,
  listTasksFilterSchema,
  taskIdSchema,
} from "./domain/taskSchemas.js";

const baseUrl = process.env.API_URL ?? "http://localhost:3000";

function fail(message: string): never {
  console.error(`erro: ${message}`);
  process.exit(1);
}

function usage(): never {
  fail(`uso: cli <comando> [args]
comandos:
  create <titulo>      cria uma tarefa
  list [all|open|done] lista tarefas (padrao: all)
  done <id>            conclui uma tarefa
  remove <id>          remove uma tarefa`);
}

function formatTask(task: Task): string {
  return `[${task.status}] ${task.id} — ${task.title}`;
}

function parseId(args: string[]): string {
  if (args.length !== 1) {
    usage();
  }
  const parsed = taskIdSchema.safeParse(args[0]);
  if (!parsed.success) {
    fail("id invalido: informe um identificador nao vazio");
  }
  return parsed.data;
}

async function callApi(path: string, init?: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, init);
  } catch {
    fail(
      `nao foi possivel conectar em ${baseUrl}. A API esta rodando? (npm run dev)`,
    );
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    fail(body?.error?.message ?? `falha na requisicao (HTTP ${response.status})`);
  }

  if (response.status === 204) {
    return null;
  }
  return response.json();
}

async function main(argv: string[]): Promise<void> {
  const [command, ...args] = argv;

  switch (command) {
    case "create": {
      const parsed = createTaskInputSchema.safeParse({ title: args.join(" ") });
      if (!parsed.success) {
        fail(parsed.error.issues.map((issue) => issue.message).join("; "));
      }
      const task = (await callApi("/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(parsed.data),
      })) as Task;
      console.log(`criada: ${formatTask(task)}`);
      return;
    }
    case "list": {
      if (args.length > 1) {
        usage();
      }
      const parsed = listTasksFilterSchema.safeParse(args[0]);
      if (!parsed.success) {
        fail("filtro invalido: use all, open ou done");
      }
      const { tasks } = (await callApi(`/tasks?filter=${parsed.data}`)) as {
        tasks: Task[];
      };
      if (tasks.length === 0) {
        console.log("nenhuma tarefa");
        return;
      }
      for (const task of tasks) {
        console.log(formatTask(task));
      }
      return;
    }
    case "done": {
      const id = parseId(args);
      const task = (await callApi(
        `/tasks/${encodeURIComponent(id)}/complete`,
        { method: "POST" },
      )) as Task;
      console.log(`concluida: ${formatTask(task)}`);
      return;
    }
    case "remove": {
      const id = parseId(args);
      await callApi(`/tasks/${encodeURIComponent(id)}`, { method: "DELETE" });
      console.log("tarefa removida");
      return;
    }
    default:
      usage();
  }
}

await main(process.argv.slice(2));
