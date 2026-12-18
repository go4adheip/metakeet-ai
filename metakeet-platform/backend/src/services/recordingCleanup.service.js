import fs from "node:fs";
import path from "node:path";
import { env } from "../config/env.js";
import { pool } from "../db/pool.js";
import { writeAuditLog } from "./audit.js";

export const PROTECTED_RECORDING_STATUSES = new Set([
  "uploading",
  "stored",
  "processing",
  "retry_pending",
  "failed",
]);

export const ELIGIBLE_RECORDING_STATUSES = new Set([
  "transcribed",
  "processed",
]);

const activeCompanyCleanups = new Map();

export function resolveFifoLimit(settings = null) {
  const configured =
    settings && typeof settings === "object"
      ? Number(settings.maxStoredRecordings)
      : NaN;
  if (Number.isFinite(configured) && configured >= 1) {
    return Math.min(1000, Math.floor(configured));
  }
  return Math.max(1, Number(env.maxStoredRecordings) || 4);
}

/**
 * Pure selector for FIFO eviction candidates within a single company scope.
 * Never selects uploading, processing, retry_pending, failed, or untranscribed audio.
 */
export function selectFifoEvictionCandidates(recordings = [], maxLimit = 4) {
  const limit = Math.max(1, Number(maxLimit) || 4);
  const eligible = (recordings || [])
    .filter((rec) => {
      if (!rec || rec.storageDeleted) return false;
      const status = String(rec.processingStatus || "").toLowerCase();
      if (PROTECTED_RECORDING_STATUSES.has(status)) return false;
      if (!ELIGIBLE_RECORDING_STATUSES.has(status)) return false;
      if (rec.meetingId && rec.hasTranscript === false) return false;
      if (rec.soleSourceForFailedMeeting) return false;
      return true;
    })
    .sort((a, b) => {
      const timeDiff =
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      if (timeDiff !== 0 && Number.isFinite(timeDiff)) return timeDiff;
      return String(a.id).localeCompare(String(b.id));
    });

  if (eligible.length <= limit) return [];
  return eligible.slice(0, eligible.length - limit);
}

async function unlinkRecordingFileSafe(storagePath) {
  if (!storagePath) {
    return { removed: true, cleanupStatus: "deleted_fifo_no_path" };
  }
  try {
    await fs.promises.unlink(storagePath);
    return { removed: true, cleanupStatus: "deleted_fifo" };
  } catch (err) {
    if (err?.code === "ENOENT") {
      return { removed: true, cleanupStatus: "deleted_fifo_already_missing" };
    }
    return {
      removed: false,
      cleanupStatus: "cleanup_failed",
      error: err?.message || "Failed to unlink recording file",
    };
  }
}

export async function getCompanyFifoLimit(companyId) {
  const { rows } = await pool.query(
    `SELECT settings_json AS settings FROM companies WHERE id = $1 LIMIT 1`,
    [companyId]
  );
  return resolveFifoLimit(rows[0]?.settings);
}

async function executeFifoCleanupForCompany(companyId, options = {}) {
  const limit =
    Number.isFinite(Number(options.limit)) && Number(options.limit) >= 1
      ? Math.floor(Number(options.limit))
      : await getCompanyFifoLimit(companyId);

  const { rows } = await pool.query(
    `SELECT r.id,
            r.company_id AS "companyId",
            r.meeting_id AS "meetingId",
            r.file_name AS "fileName",
            r.storage_path AS "storagePath",
            r.size_bytes AS "sizeBytes",
            r.processing_status AS "processingStatus",
            r.storage_deleted AS "storageDeleted",
            r.created_at AS "createdAt",
            EXISTS (
              SELECT 1 FROM transcripts t
              WHERE t.meeting_id = r.meeting_id AND t.company_id = r.company_id
            ) AS "hasTranscript"
     FROM recordings r
     WHERE r.company_id = $1
       AND r.storage_deleted = FALSE
     ORDER BY r.created_at ASC, r.id ASC`,
    [companyId]
  );

  const candidates = selectFifoEvictionCandidates(rows, limit);
  const summary = {
    companyId,
    limit,
    scannedCount: rows.length,
    deletedCount: 0,
    failedCount: 0,
    deletedRecordings: [],
    errors: [],
  };

  for (const rec of candidates) {
    const timestamp = new Date().toISOString();
    const unlinkResult = await unlinkRecordingFileSafe(rec.storagePath);

    if (!unlinkResult.removed) {
      summary.failedCount += 1;
      const errEntry = {
        recordingId: rec.id,
        fileName: rec.fileName,
        timestamp,
        cleanupStatus: unlinkResult.cleanupStatus,
        error: unlinkResult.error,
      };
      summary.errors.push(errEntry);
      await pool
        .query(
          `UPDATE recordings
           SET cleanup_status = $3, cleanup_reason = $4
           WHERE id = $1 AND company_id = $2`,
          [rec.id, companyId, "cleanup_failed", unlinkResult.error || "unlink failed"]
        )
        .catch(() => {});
      console.error(
        `[FIFO Cleanup] Failed recordingId=${rec.id} timestamp=${timestamp} status=cleanup_failed error=${unlinkResult.error}`
      );
      continue;
    }

    const reason = `Exceeded company FIFO retention limit (${limit})`;
    await pool.query(
      `UPDATE recordings
       SET storage_deleted = TRUE,
           storage_deleted_at = $3,
           cleanup_status = $4,
           cleanup_reason = $5
       WHERE id = $1 AND company_id = $2`,
      [rec.id, companyId, timestamp, unlinkResult.cleanupStatus, reason]
    );

    await writeAuditLog({
      companyId,
      actorName: "FIFO Retention Worker",
      actorRole: "System",
      action: "RECORDING_FIFO_CLEANUP",
      target: rec.fileName,
      detail: `recordingId=${rec.id} | timestamp=${timestamp} | cleanupStatus=${unlinkResult.cleanupStatus} | limit=${limit}`,
    });

    console.info(
      `[FIFO Cleanup] Deleted recordingId=${rec.id} companyId=${companyId} timestamp=${timestamp} status=${unlinkResult.cleanupStatus}`
    );

    summary.deletedCount += 1;
    summary.deletedRecordings.push({
      recordingId: rec.id,
      fileName: rec.fileName,
      meetingId: rec.meetingId,
      createdAt: rec.createdAt,
      deletedAt: timestamp,
      cleanupStatus: unlinkResult.cleanupStatus,
      sizeBytes: Number(rec.sizeBytes || 0),
    });
  }

  return summary;
}

/**
 * Serializes FIFO cleanup per company so concurrent post-processing jobs cannot race.
 */
export function runFifoCleanupForCompany(companyId, options = {}) {
  if (!companyId) return Promise.resolve({ deletedCount: 0, deletedRecordings: [] });

  const previous = activeCompanyCleanups.get(companyId) || Promise.resolve();
  const nextRun = previous
    .catch(() => {})
    .then(() => executeFifoCleanupForCompany(companyId, options))
    .finally(() => {
      if (activeCompanyCleanups.get(companyId) === nextRun) {
        activeCompanyCleanups.delete(companyId);
      }
    });

  activeCompanyCleanups.set(companyId, nextRun);
  return nextRun;
}

/**
 * Triggers FIFO cleanup on the next event loop turn so API responses stay fast.
 */
export function scheduleFifoCleanup(companyId, options = {}) {
  if (!companyId) return;
  setImmediate(() => {
    runFifoCleanupForCompany(companyId, options).catch((err) => {
      console.error(
        `[FIFO Cleanup] Background cleanup error for company ${companyId}:`,
        err?.message || err
      );
    });
  });
}

export async function cleanupStaleTempAudioFiles(maxAgeMs = 30 * 60 * 1000) {
  const tempDir = path.resolve(env.mediaStorageDir, "stt-temp");
  if (!fs.existsSync(tempDir)) return 0;

  let removed = 0;
  const now = Date.now();
  const entries = await fs.promises.readdir(tempDir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fullPath = path.join(tempDir, entry.name);
    try {
      const stat = await fs.promises.stat(fullPath);
      if (now - stat.mtimeMs >= maxAgeMs) {
        await fs.promises.unlink(fullPath);
        removed += 1;
      }
    } catch {
      // Best-effort cleanup of stale temp files
    }
  }
  return removed;
}

/**
 * Startup recovery + FIFO sweep so interruptions or restarts never leave stale active excess audio.
 */
export async function runStartupRecordingCleanup() {
  try {
    await cleanupStaleTempAudioFiles().catch(() => 0);

    // Recover recordings stranded in 'uploading' or 'processing' across an interrupted restart
    await pool.query(
      `UPDATE recordings r
       SET processing_status = CASE
         WHEN r.meeting_id IS NOT NULL AND EXISTS (
           SELECT 1 FROM transcripts t
           WHERE t.meeting_id = r.meeting_id AND t.company_id = r.company_id
         ) THEN 'transcribed'
         ELSE 'retry_pending'
       END
       WHERE r.storage_deleted = FALSE
         AND r.processing_status IN ('uploading', 'processing')
         AND r.created_at < NOW() - INTERVAL '15 minutes'`
    );

    const { rows: companies } = await pool.query(`SELECT id FROM companies`);
    for (const c of companies) {
      await runFifoCleanupForCompany(c.id).catch((err) => {
        console.error(`[FIFO Startup] Company ${c.id} sweep failed:`, err?.message || err);
      });
    }
  } catch (err) {
    console.error("[FIFO Startup] Recording cleanup sweep failed:", err?.message || err);
  }
}
