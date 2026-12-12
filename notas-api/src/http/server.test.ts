import assert from "node:assert/strict";
import type { Server } from "node:http";
import test from "node:test";
import { TaskService } from "../service/taskService.js";
import { InMemoryTaskStore } from "../store/taskStore.js";
import { createServer } from "./server.js";

async function withServer(
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const service = new TaskService(new InMemoryTaskStore());
  const server: Server = createServer(service);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("falha ao obter porta do servidor de teste");
  }
  try {
    await fn(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

async function createTask(baseUrl: string, title: string): Promise<Response> {
  return fetch(`${baseUrl}/tasks`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title }),
  });
}

test("POST /tasks cria tarefa e retorna 201", async () => {
  await withServer(async (baseUrl) => {
    const response = await createTask(baseUrl, "Comprar leite");
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.ok(body.id.length > 0);
    assert.equal(body.title, "Comprar leite");
    assert.equal(body.status, "open");
  });
});

test("POST /tasks com titulo invalido retorna 400 VALIDATION_ERROR", async () => {
  await withServer(async (baseUrl) => {
    const response = await createTask(baseUrl, "   ");
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.error.code, "VALIDATION_ERROR");
  });
});

test("POST /tasks com JSON malformado retorna 400", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{invalido",
    });
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.error.code, "VALIDATION_ERROR");
  });
});

test("POST /tasks sem corpo retorna 400", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/tasks`, { method: "POST" });
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.error.code, "VALIDATION_ERROR");
  });
});

test("GET /tasks sem filtro retorna todas as tarefas", async () => {
  await withServer(async (baseUrl) => {
    await createTask(baseUrl, "aberta");
    const concluida = await (await createTask(baseUrl, "concluida")).json();
    await fetch(`${baseUrl}/tasks/${concluida.id}/complete`, { method: "POST" });

    const response = await fetch(`${baseUrl}/tasks`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.tasks.length, 2);
  });
});

test("GET /tasks?filter=open retorna apenas abertas", async () => {
  await withServer(async (baseUrl) => {
    await createTask(baseUrl, "aberta");
    const concluida = await (await createTask(baseUrl, "concluida")).json();
    await fetch(`${baseUrl}/tasks/${concluida.id}/complete`, { method: "POST" });

    const response = await fetch(`${baseUrl}/tasks?filter=open`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.tasks.length, 1);
    assert.equal(body.tasks[0].title, "aberta");
  });
});

test("GET /tasks?filter=done retorna apenas concluidas", async () => {
  await withServer(async (baseUrl) => {
    await createTask(baseUrl, "aberta");
    const concluida = await (await createTask(baseUrl, "concluida")).json();
    await fetch(`${baseUrl}/tasks/${concluida.id}/complete`, { method: "POST" });

    const response = await fetch(`${baseUrl}/tasks?filter=done`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.tasks.length, 1);
    assert.equal(body.tasks[0].title, "concluida");
  });
});

test("GET /tasks com filtro invalido retorna 400", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/tasks?filter=pending`);
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.error.code, "VALIDATION_ERROR");
  });
});

test("POST /tasks/:id/complete conclui tarefa e retorna 200", async () => {
  await withServer(async (baseUrl) => {
    const task = await (await createTask(baseUrl, "finalizar")).json();

    const response = await fetch(`${baseUrl}/tasks/${task.id}/complete`, {
      method: "POST",
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.id, task.id);
    assert.equal(body.status, "done");
    assert.equal(body.title, "finalizar");
  });
});

test("POST /tasks/:id/complete em tarefa ja concluida e idempotente", async () => {
  await withServer(async (baseUrl) => {
    const task = await (await createTask(baseUrl, "finalizar")).json();
    await fetch(`${baseUrl}/tasks/${task.id}/complete`, { method: "POST" });

    const response = await fetch(`${baseUrl}/tasks/${task.id}/complete`, {
      method: "POST",
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.status, "done");
  });
});

test("POST /tasks/:id/complete com id inexistente retorna 404 TASK_NOT_FOUND", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/tasks/id-inexistente/complete`, {
      method: "POST",
    });
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.equal(body.error.code, "TASK_NOT_FOUND");
  });
});

test("DELETE /tasks/:id remove e retorna 204", async () => {
  await withServer(async (baseUrl) => {
    const task = await (await createTask(baseUrl, "remover")).json();

    const response = await fetch(`${baseUrl}/tasks/${task.id}`, {
      method: "DELETE",
    });

    assert.equal(response.status, 204);

    const list = await (await fetch(`${baseUrl}/tasks`)).json();
    assert.equal(list.tasks.length, 0);
  });
});

test("DELETE /tasks/:id com id inexistente retorna 404", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/tasks/id-inexistente`, {
      method: "DELETE",
    });
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.equal(body.error.code, "TASK_NOT_FOUND");
  });
});

test("fluxo completo: criar, listar, concluir e remover", async () => {
  await withServer(async (baseUrl) => {
    const task = await (await createTask(baseUrl, "fluxo")).json();

    let list = await (await fetch(`${baseUrl}/tasks?filter=open`)).json();
    assert.equal(list.tasks.length, 1);

    await fetch(`${baseUrl}/tasks/${task.id}/complete`, { method: "POST" });
    list = await (await fetch(`${baseUrl}/tasks?filter=done`)).json();
    assert.equal(list.tasks.length, 1);

    await fetch(`${baseUrl}/tasks/${task.id}`, { method: "DELETE" });
    list = await (await fetch(`${baseUrl}/tasks`)).json();
    assert.equal(list.tasks.length, 0);
  });
});
