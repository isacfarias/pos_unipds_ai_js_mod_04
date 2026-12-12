import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryTaskStore } from "./taskStore.js";

test("insert cria tarefa com id, titulo e status open", () => {
  const store = new InMemoryTaskStore();
  const task = store.insert("Comprar leite");

  assert.ok(task.id.length > 0);
  assert.equal(task.title, "Comprar leite");
  assert.equal(task.status, "open");
});

test("insert gera ids unicos", () => {
  const store = new InMemoryTaskStore();
  const ids = new Set(
    Array.from({ length: 50 }, () => store.insert("tarefa").id),
  );

  assert.equal(ids.size, 50);
});

test("list sem filtro retorna todas em ordem de insercao", () => {
  const store = new InMemoryTaskStore();
  store.insert("primeira");
  store.insert("segunda");
  store.insert("terceira");

  const tasks = store.list();

  assert.equal(tasks.length, 3);
  assert.deepEqual(
    tasks.map((task) => task.title),
    ["primeira", "segunda", "terceira"],
  );
});

test("list filtrada por status retorna apenas tarefas do estado", () => {
  const store = new InMemoryTaskStore();
  const aberta = store.insert("aberta");
  const concluida = store.insert("concluida");
  store.save({ ...concluida, status: "done" });

  const abertas = store.list("open");
  const concluidas = store.list("done");

  assert.deepEqual(
    abertas.map((task) => task.id),
    [aberta.id],
  );
  assert.deepEqual(
    concluidas.map((task) => task.id),
    [concluida.id],
  );
});

test("findById retorna a tarefa existente e undefined para desconhecido", () => {
  const store = new InMemoryTaskStore();
  const task = store.insert("buscar");

  assert.equal(store.findById(task.id)?.title, "buscar");
  assert.equal(store.findById("id-inexistente"), undefined);
});

test("save atualiza a tarefa mantendo a ordem de insercao", () => {
  const store = new InMemoryTaskStore();
  const primeira = store.insert("primeira");
  const segunda = store.insert("segunda");

  store.save({ ...primeira, status: "done" });

  const tasks = store.list();
  assert.equal(tasks[0]?.status, "done");
  assert.deepEqual(
    tasks.map((task) => task.id),
    [primeira.id, segunda.id],
  );
});

test("remove exclui a tarefa e retorna true; false para desconhecido", () => {
  const store = new InMemoryTaskStore();
  const task = store.insert("remover");

  assert.equal(store.remove(task.id), true);
  assert.equal(store.findById(task.id), undefined);
  assert.equal(store.list().length, 0);
  assert.equal(store.remove(task.id), false);
});
