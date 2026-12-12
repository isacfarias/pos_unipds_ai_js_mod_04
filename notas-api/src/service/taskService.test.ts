import assert from "node:assert/strict";
import test from "node:test";
import { TaskNotFoundError } from "../domain/task.js";
import { InMemoryTaskStore } from "../store/taskStore.js";
import { TaskService } from "./taskService.js";

function createService() {
  return new TaskService(new InMemoryTaskStore());
}

test("createTask cria tarefa no estado open", () => {
  const service = createService();
  const task = service.createTask("Estudar zod");

  assert.equal(task.status, "open");
  assert.equal(task.title, "Estudar zod");
});

test("listTasks com all retorna abertas e concluidas", () => {
  const service = createService();
  service.createTask("aberta");
  const concluida = service.createTask("concluida");
  service.completeTask(concluida.id);

  assert.equal(service.listTasks("all").length, 2);
  assert.equal(service.listTasks().length, 2);
});

test("listTasks com open retorna apenas abertas", () => {
  const service = createService();
  const aberta = service.createTask("aberta");
  const concluida = service.createTask("concluida");
  service.completeTask(concluida.id);

  const tasks = service.listTasks("open");

  assert.deepEqual(
    tasks.map((task) => task.id),
    [aberta.id],
  );
});

test("listTasks com done retorna apenas concluidas", () => {
  const service = createService();
  service.createTask("aberta");
  const concluida = service.createTask("concluida");
  service.completeTask(concluida.id);

  const tasks = service.listTasks("done");

  assert.deepEqual(
    tasks.map((task) => task.id),
    [concluida.id],
  );
});

test("completeTask altera estado para done preservando id e titulo", () => {
  const service = createService();
  const task = service.createTask("finalizar");

  const completed = service.completeTask(task.id);

  assert.equal(completed.id, task.id);
  assert.equal(completed.title, "finalizar");
  assert.equal(completed.status, "done");
  assert.equal(service.listTasks("done").length, 1);
});

test("completeTask em tarefa ja concluida e idempotente", () => {
  const service = createService();
  const task = service.createTask("finalizar");
  service.completeTask(task.id);

  const again = service.completeTask(task.id);

  assert.equal(again.status, "done");
  assert.equal(service.listTasks("all").length, 1);
  assert.equal(service.listTasks("done").length, 1);
});

test("completeTask em id inexistente lanca TaskNotFoundError", () => {
  const service = createService();

  assert.throws(
    () => service.completeTask("id-inexistente"),
    (error: unknown) => error instanceof TaskNotFoundError,
  );
});

test("removeTask remove tarefa open", () => {
  const service = createService();
  const task = service.createTask("remover");

  service.removeTask(task.id);

  assert.equal(service.listTasks("all").length, 0);
});

test("removeTask remove tarefa done", () => {
  const service = createService();
  const task = service.createTask("remover");
  service.completeTask(task.id);

  service.removeTask(task.id);

  assert.equal(service.listTasks("all").length, 0);
});

test("removeTask em id inexistente lanca TaskNotFoundError", () => {
  const service = createService();

  assert.throws(
    () => service.removeTask("id-inexistente"),
    (error: unknown) => error instanceof TaskNotFoundError,
  );
});

test("tarefa removida nao aparece em listagens posteriores", () => {
  const service = createService();
  const mantida = service.createTask("mantida");
  const removida = service.createTask("removida");

  service.removeTask(removida.id);

  assert.deepEqual(
    service.listTasks("all").map((task) => task.id),
    [mantida.id],
  );
});
