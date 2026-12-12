import assert from "node:assert/strict";
import test from "node:test";
import {
  createTaskInputSchema,
  listTasksFilterSchema,
  taskIdSchema,
} from "./taskSchemas.js";

test("createTaskInputSchema aceita titulo valido", () => {
  const result = createTaskInputSchema.parse({ title: "Comprar leite" });
  assert.equal(result.title, "Comprar leite");
});

test("createTaskInputSchema aceita titulo com exatos 100 caracteres", () => {
  const title = "a".repeat(100);
  const result = createTaskInputSchema.parse({ title });
  assert.equal(result.title, title);
});

test("createTaskInputSchema normaliza espacos nas extremidades", () => {
  const result = createTaskInputSchema.parse({ title: "  lavar louca  " });
  assert.equal(result.title, "lavar louca");
});

test("createTaskInputSchema rejeita titulo ausente", () => {
  assert.throws(() => createTaskInputSchema.parse({}));
});

test("createTaskInputSchema rejeita titulo vazio", () => {
  assert.throws(() => createTaskInputSchema.parse({ title: "" }));
});

test("createTaskInputSchema rejeita titulo com apenas espacos", () => {
  assert.throws(() => createTaskInputSchema.parse({ title: "   \t  " }));
});

test("createTaskInputSchema rejeita titulo com mais de 100 caracteres", () => {
  assert.throws(() =>
    createTaskInputSchema.parse({ title: "a".repeat(101) }),
  );
});

test("listTasksFilterSchema usa all como padrao quando omitido", () => {
  assert.equal(listTasksFilterSchema.parse(undefined), "all");
});

test("listTasksFilterSchema aceita all, open e done", () => {
  assert.equal(listTasksFilterSchema.parse("all"), "all");
  assert.equal(listTasksFilterSchema.parse("open"), "open");
  assert.equal(listTasksFilterSchema.parse("done"), "done");
});

test("listTasksFilterSchema rejeita filtro invalido", () => {
  assert.throws(() => listTasksFilterSchema.parse("pending"));
  assert.throws(() => listTasksFilterSchema.parse(""));
});

test("taskIdSchema aceita id nao vazio", () => {
  assert.equal(taskIdSchema.parse("abc-123"), "abc-123");
});

test("taskIdSchema rejeita id vazio ou so com espacos", () => {
  assert.throws(() => taskIdSchema.parse(""));
  assert.throws(() => taskIdSchema.parse("   "));
});
