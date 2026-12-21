import { createApp } from "./app.js";
import { env, validateRuntimeConfig } from "./config/env.js";
import { verifyDatabaseConnection } from "./db/pool.js";
import { runStartupRecordingCleanup } from "./services/recordingCleanup.service.js";

validateRuntimeConfig();
const app = createApp();

app.listen(env.port, env.host, async () => {
  const db = await verifyDatabaseConnection();
  console.log(`METAKEET Platform Backend listening on http://${env.host}:${env.port}`);
  console.log(
    db.connected
      ? `PostgreSQL connected (server time: ${db.serverTime})`
      : `PostgreSQL NOT connected: ${db.error}`
  );
  if (db.connected) {
    setImmediate(() => {
      runStartupRecordingCleanup();
    });
  }
});
