import pg from "pg";
import { env } from "../config/env.js";

const { Pool } = pg;

export const pool = env.databaseUrl
  ? new Pool({
      connectionString: env.databaseUrl,
      connectionTimeoutMillis: 2500,
      idleTimeoutMillis: 15000,
    })
  : null;

export async function checkDatabaseHealth() {
  if (!pool) {
    return { connected: false, reason: "DATABASE_URL not configured" };
  }
  try {
    await pool.query("SELECT 1");
    return { connected: true };
  } catch (err) {
    return { connected: false, reason: err.message };
  }
}
