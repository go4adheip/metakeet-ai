import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "./pool.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runMigrations() {
  if (!pool) {
    console.error("DATABASE_URL is not configured in backend/.env");
    process.exit(1);
  }

  const schemaPath = path.join(__dirname, "schema.sql");
  const sql = await fs.readFile(schemaPath, "utf8");

  console.log("Applying METAKEET AI PostgreSQL schema...");
  await pool.query(sql);
  console.log("PostgreSQL schema migration completed successfully.");
  await pool.end();
}

runMigrations().catch((err) => {
  console.error("Migration failed:", err.message);
  process.exit(1);
});
