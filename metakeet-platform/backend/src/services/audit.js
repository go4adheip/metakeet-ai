import { pool } from "../db/pool.js";

export async function writeAuditLog({
  companyId,
  userId = null,
  actorName,
  actorRole,
  action,
  target,
  detail = "",
  ipAddress = "",
}) {
  await pool.query(
    `INSERT INTO audit_logs (company_id, actor_user_id, actor_name, actor_role, action, target, detail, ip_address)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [companyId, userId, actorName, actorRole, action, target, detail, ipAddress]
  );
}
