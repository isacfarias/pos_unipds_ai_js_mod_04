import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import type { Server } from "node:http";
import test from "node:test";
import { promisify } from "node:util";
import { createServer } from "./http/server.js";
import { TaskService } from "./service/taskService.js";
import { InMemoryTaskStore } from "./store/taskStore.js";

const execFileAsync = promisify(execFile);

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

async function runCli(baseUrl: string, args: string[]): Promise<CliResult> {
  try {
    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      ["--import", "tsx", "src/cli.ts", ...args],
      { env: { ...process.env, API_URL: baseUrl } },
    );
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failure = error as {
      code?: number;
      stdout?: string;
      stderr?: string;
    };
    return {
      code: failure.code ?? 1,
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? "",
    };
  }
}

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

function extractId(stdout: string): string {
  const match = stdout.match(/\[[^\]]+\] (\S+) —/);
  assert.ok(match, `id nao encontrado na saida: ${stdout}`);
  return match[1]!;
}

test("create imprime tarefa criada e sai com codigo 0", async () => {
  await withServer(async (baseUrl) => {
    const result = await runCli(baseUrl, ["create", "Comprar", "leite"]);

    assert.equal(result.code, 0);
    assert.match(result.stdout, /^criada: \[open\] \S+ — Comprar leite/);
    assert.equal(result.stderr, "");
  });
});

test("create sem titulo falha com erro em stderr e codigo 1", async () => {
  await withServer(async (baseUrl) => {
    const result = await runCli(baseUrl, ["create"]);

    assert.equal(result.code, 1);
    assert.match(result.stderr, /^erro: /);
  });
});

test("list sem filtro usa all e lista abertas e concluidas", async () => {
  await withServer(async (baseUrl) => {
    await runCli(baseUrl, ["create", "aberta"]);
    const created = await runCli(baseUrl, ["create", "concluida"]);
    await runCli(baseUrl, ["done", extractId(created.stdout)]);

    const result = await runCli(baseUrl, ["list"]);

    assert.equal(result.code, 0);
    const lines = result.stdout.trim().split("\n");
    assert.equal(lines.length, 2);
    assert.ok(lines.some((line) => line.includes("[open]")));
    assert.ok(lines.some((line) => line.includes("[done]")));
  });
});

test("list com filtro open retorna apenas abertas", async () => {
  await withServer(async (baseUrl) => {
    await runCli(baseUrl, ["create", "aberta"]);
    const created = await runCli(baseUrl, ["create", "concluida"]);
    await runCli(baseUrl, ["done", extractId(created.stdout)]);

    const result = await runCli(baseUrl, ["list", "open"]);

    assert.equal(result.code, 0);
    assert.match(result.stdout, /\[open\]/);
    assert.doesNotMatch(result.stdout, /\[done\]/);
  });
});

test("list com filtro done retorna apenas concluidas", async () => {
  await withServer(async (baseUrl) => {
    await runCli(baseUrl, ["create", "aberta"]);
    const created = await runCli(baseUrl, ["create", "concluida"]);
    await runCli(baseUrl, ["done", extractId(created.stdout)]);

    const result = await runCli(baseUrl, ["list", "done"]);

    assert.equal(result.code, 0);
    assert.match(result.stdout, /\[done\]/);
    assert.doesNotMatch(result.stdout, /\[open\]/);
  });
});

test("list com filtro invalido falha com codigo 1", async () => {
  await withServer(async (baseUrl) => {
    const result = await runCli(baseUrl, ["list", "pending"]);

    assert.equal(result.code, 1);
    assert.match(result.stderr, /^erro: /);
  });
});

test("list vazio imprime nenhuma tarefa", async () => {
  await withServer(async (baseUrl) => {
    const result = await runCli(baseUrl, ["list"]);

    assert.equal(result.code, 0);
    assert.match(result.stdout, /nenhuma tarefa/);
  });
});

test("done conclui tarefa existente", async () => {
  await withServer(async (baseUrl) => {
    const created = await runCli(baseUrl, ["create", "finalizar"]);
    const id = extractId(created.stdout);

    const result = await runCli(baseUrl, ["done", id]);

    assert.equal(result.code, 0);
    assert.match(result.stdout, new RegExp(`^concluida: \\[done\\] ${id} —`));
  });
});

test("done com id inexistente falha e informa nao encontrada", async () => {
  await withServer(async (baseUrl) => {
    const result = await runCli(baseUrl, ["done", "id-inexistente"]);

    assert.equal(result.code, 1);
    assert.match(result.stderr, /nao encontrada/);
  });
});

test("remove exclui tarefa e confirma", async () => {
  await withServer(async (baseUrl) => {
    const created = await runCli(baseUrl, ["create", "remover"]);
    const id = extractId(created.stdout);

    const result = await runCli(baseUrl, ["remove", id]);

    assert.equal(result.code, 0);
    assert.match(result.stdout, /tarefa removida/);

    const list = await runCli(baseUrl, ["list"]);
    assert.match(list.stdout, /nenhuma tarefa/);
  });
});

test("remove com id inexistente falha e informa nao encontrada", async () => {
  await withServer(async (baseUrl) => {
    const result = await runCli(baseUrl, ["remove", "id-inexistente"]);

    assert.equal(result.code, 1);
    assert.match(result.stderr, /nao encontrada/);
  });
});

test("sem comando exibe uso e falha", async () => {
  await withServer(async (baseUrl) => {
    const result = await runCli(baseUrl, []);

    assert.equal(result.code, 1);
    assert.match(result.stderr, /uso: cli/);
  });
});

test("servidor fora do ar gera mensagem clara de conexao", async () => {
  const result = await runCli("http://127.0.0.1:1", ["list"]);

  assert.equal(result.code, 1);
  assert.match(result.stderr, /A API esta rodando/);
});
