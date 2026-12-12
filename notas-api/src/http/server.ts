import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { ZodError } from "zod";
import { TaskNotFoundError } from "../domain/task.js";
import {
  createTaskInputSchema,
  listTasksFilterSchema,
  taskIdSchema,
} from "../domain/taskSchemas.js";
import type { TaskService } from "../service/taskService.js";

type ErrorCode =
  | "VALIDATION_ERROR"
  | "TASK_NOT_FOUND"
  | "NOT_FOUND"
  | "INTERNAL_ERROR";

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function sendError(
  res: ServerResponse,
  status: number,
  code: ErrorCode,
  message: string,
): void {
  sendJson(res, status, { error: { code, message } });
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (raw.trim() === "") {
    throw new Error("corpo da requisicao vazio");
  }
  return JSON.parse(raw);
}

function validationMessage(error: ZodError): string {
  return error.issues.map((issue) => issue.message).join("; ");
}

async function handleRequest(
  service: TaskService,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  const method = req.method ?? "GET";

  if (method === "POST" && url.pathname === "/tasks") {
    const body = await readBody(req);
    const input = createTaskInputSchema.parse(body);
    const task = service.createTask(input.title);
    sendJson(res, 201, task);
    return;
  }

  if (method === "GET" && url.pathname === "/tasks") {
    const filterParam = url.searchParams.get("filter") ?? undefined;
    const filter = listTasksFilterSchema.parse(filterParam);
    sendJson(res, 200, { tasks: service.listTasks(filter) });
    return;
  }

  const completeMatch = url.pathname.match(/^\/tasks\/([^/]+)\/complete$/);
  if (method === "POST" && completeMatch) {
    const id = taskIdSchema.parse(decodeURIComponent(completeMatch[1]!));
    sendJson(res, 200, service.completeTask(id));
    return;
  }

  const deleteMatch = url.pathname.match(/^\/tasks\/([^/]+)$/);
  if (method === "DELETE" && deleteMatch) {
    const id = taskIdSchema.parse(decodeURIComponent(deleteMatch[1]!));
    service.removeTask(id);
    res.writeHead(204);
    res.end();
    return;
  }

  sendError(res, 404, "NOT_FOUND", `rota nao encontrada: ${method} ${url.pathname}`);
}

export function createServer(service: TaskService): Server {
  return createHttpServer((req, res) => {
    handleRequest(service, req, res).catch((error: unknown) => {
      if (error instanceof ZodError) {
        sendError(res, 400, "VALIDATION_ERROR", validationMessage(error));
        return;
      }
      if (error instanceof TaskNotFoundError) {
        sendError(res, 404, "TASK_NOT_FOUND", error.message);
        return;
      }
      if (error instanceof SyntaxError) {
        sendError(res, 400, "VALIDATION_ERROR", "corpo da requisicao nao e JSON valido");
        return;
      }
      if (error instanceof Error && error.message === "corpo da requisicao vazio") {
        sendError(res, 400, "VALIDATION_ERROR", error.message);
        return;
      }
      sendError(res, 500, "INTERNAL_ERROR", "erro interno");
    });
  });
}
