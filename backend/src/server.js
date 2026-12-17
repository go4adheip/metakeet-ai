import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { getStorageMode } from "./services/repository.js";

const app = createApp();

app.listen(env.port, env.host, async () => {
  const storage = await getStorageMode().catch((err) => ({
    mode: "unavailable",
    databaseConnected: false,
    reason: err.message,
  }));

  console.log(`METAKEET AI Backend listening on http://${env.host}:${env.port}`);
  console.log(
    `Storage mode: ${storage.mode} (PostgreSQL connected: ${storage.databaseConnected})`
  );
});
