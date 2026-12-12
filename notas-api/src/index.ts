import { createServer } from "./http/server.js";
import { TaskService } from "./service/taskService.js";
import { InMemoryTaskStore } from "./store/taskStore.js";

const port = Number(process.env.PORT ?? 3000);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`PORT invalida: ${process.env.PORT}`);
  process.exit(1);
}

const store = new InMemoryTaskStore();
const service = new TaskService(store);
const server = createServer(service);

server.listen(port, () => {
  console.log(`API de tarefas ouvindo em http://localhost:${port}`);
});
