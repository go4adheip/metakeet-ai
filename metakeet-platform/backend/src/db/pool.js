import pg from "pg";
import { env } from "../config/env.js";

const { Pool } = pg;

function isLocalDatabaseUrl(url = "") {
  return (
    url.includes("127.0.0.1") ||
    url.includes("localhost") ||
    url.includes("sslmode=disable")
  );
}

function buildPoolConfig() {
  if (env.databaseUrl) {
    const useSsl = !isLocalDatabaseUrl(env.databaseUrl);
    return {
      connectionString: env.databaseUrl,
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 30000,
    };
  }
  return {
    host: env.pgHost,
    port: env.pgPort,
    user: env.pgUser,
    password: env.pgPassword,
    database: env.pgDatabase,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 30000,
  };
}

export const pool = new Pool(buildPoolConfig());

export async function verifyDatabaseConnection() {
  try {
    const res = await pool.query("SELECT NOW() AS server_time");
    return {
      connected: true,
      serverTime: res.rows[0]?.server_time,
    };
  } catch (err) {
    return {
      connected: false,
      error: err.message,
    };
  }
}
