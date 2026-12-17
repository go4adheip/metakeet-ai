import bcrypt from "bcryptjs";
import { env } from "../config/env.js";
import { checkDatabaseHealth, pool } from "../db/pool.js";
import { createInMemoryDemoStore } from "./demoStore.js";

const memoryStore = createInMemoryDemoStore();

export async function getStorageMode() {
  const health = await checkDatabaseHealth();
  if (health.connected) {
    return { mode: "postgresql", databaseConnected: true };
  }
  if (env.allowDemoFallback) {
    return {
      mode: "demo-memory",
      databaseConnected: false,
      reason: health.reason,
    };
  }
  throw new Error(`PostgreSQL unavailable and demo fallback disabled: ${health.reason}`);
}

const sanitizeUser = (u) => {
  if (!u) return null;
  const { passwordHash: _ph, password_hash: _ph2, ...safe } = u;
  void _ph;
  void _ph2;
  return safe;
};

export const repository = {
  async findUserByEmail(email) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT id, company_id AS "companyId", name, email, password_hash AS "passwordHash", role, title, department_name AS department, status
         FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
        [email]
      );
      return rows[0] || null;
    }
    return (
      memoryStore.users.find(
        (u) => u.email.toLowerCase() === email.toLowerCase()
      ) || null
    );
  },

  async findUserById(userId, companyId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT id, company_id AS "companyId", name, email, role, title, department_name AS department, status
         FROM users WHERE id = $1 AND company_id = $2 LIMIT 1`,
        [userId, companyId]
      );
      return rows[0] || null;
    }
    return sanitizeUser(
      memoryStore.users.find(
        (u) => u.id === userId && u.companyId === companyId
      )
    );
  },

  async registerCompanyAndAdmin({
    companyName,
    domain,
    adminName,
    email,
    password,
  }) {
    const storage = await getStorageMode();
    const passwordHash = await bcrypt.hash(password, 10);
    const companyId = `comp_${Date.now()}`;
    const userId = `usr_${Date.now()}`;

    if (storage.mode === "postgresql") {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          `INSERT INTO companies (id, name, domain, seats_used, seats_total) VALUES ($1,$2,$3,1,25)`,
          [companyId, companyName, domain]
        );
        await client.query(
          `INSERT INTO departments (id, company_id, name, lead_name) VALUES ($1,$2,$3,$4)`,
          [`dept_${Date.now()}`, companyId, "Operations", adminName]
        );
        await client.query(
          `INSERT INTO users (id, company_id, name, email, password_hash, role, title, department_name)
           VALUES ($1,$2,$3,$4,$5,'Company Admin','Administrator','Operations')`,
          [userId, companyId, adminName, email, passwordHash]
        );
        await client.query(
          `INSERT INTO subscriptions (id, company_id, plan_id, plan_name, price_per_user_inr, seats_purchased)
           VALUES ($1,$2,'plan_pro','Pro Plan',199,25)`,
          [`sub_${companyId}`, companyId]
        );
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
      return {
        company: { id: companyId, name: companyName, domain, seatsUsed: 1, seatsTotal: 25 },
        user: {
          id: userId,
          companyId,
          name: adminName,
          email,
          role: "Company Admin",
          department: "Operations",
        },
      };
    }

    if (memoryStore.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) {
      const err = new Error("Email already registered");
      err.code = "23505";
      throw err;
    }

    const company = {
      id: companyId,
      name: companyName,
      domain,
      industry: "Enterprise SaaS",
      seatsUsed: 1,
      seatsTotal: 25,
      settings: { retentionDays: 90, requireParticipantConsent: true },
    };
    const user = {
      id: userId,
      companyId,
      name: adminName,
      email,
      passwordHash,
      role: "Company Admin",
      title: "Administrator",
      department: "Operations",
      status: "Active",
    };
    memoryStore.companies.push(company);
    memoryStore.departments.push({
      id: `dept_${Date.now()}`,
      companyId,
      name: "Operations",
      lead: adminName,
    });
    memoryStore.users.push(user);
    return { company, user: sanitizeUser(user) };
  },

  async getCompany(companyId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT id, name, domain, industry, headquarters, plan_name AS plan, seats_used AS "seatsUsed", seats_total AS "seatsTotal", settings_json AS settings
         FROM companies WHERE id = $1 LIMIT 1`,
        [companyId]
      );
      return rows[0] || null;
    }
    return memoryStore.companies.find((c) => c.id === companyId) || null;
  },

  async updateCompany(companyId, patch) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const current = await this.getCompany(companyId);
      if (!current) return null;
      const { rows } = await pool.query(
        `UPDATE companies
         SET name = $2, domain = $3, industry = $4, settings_json = $5, updated_at = NOW()
         WHERE id = $1
         RETURNING id, name, domain, industry, headquarters, plan_name AS plan, seats_used AS "seatsUsed", seats_total AS "seatsTotal", settings_json AS settings`,
        [
          companyId,
          patch.name ?? current.name,
          patch.domain ?? current.domain,
          patch.industry ?? current.industry,
          JSON.stringify(patch.settings ?? current.settings ?? {}),
        ]
      );
      return rows[0];
    }
    const idx = memoryStore.companies.findIndex((c) => c.id === companyId);
    if (idx === -1) return null;
    memoryStore.companies[idx] = { ...memoryStore.companies[idx], ...patch };
    return memoryStore.companies[idx];
  },

  async listDepartments(companyId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT id, company_id AS "companyId", name, lead_name AS lead FROM departments WHERE company_id = $1 ORDER BY name ASC`,
        [companyId]
      );
      return rows;
    }
    return memoryStore.departments.filter((d) => d.companyId === companyId);
  },

  async createDepartment(companyId, { name, lead }) {
    const storage = await getStorageMode();
    const id = `dept_${Date.now()}`;
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `INSERT INTO departments (id, company_id, name, lead_name) VALUES ($1,$2,$3,$4)
         RETURNING id, company_id AS "companyId", name, lead_name AS lead`,
        [id, companyId, name, lead || "Unassigned"]
      );
      return rows[0];
    }
    const dept = { id, companyId, name, lead: lead || "Unassigned" };
    memoryStore.departments.push(dept);
    return dept;
  },

  async listUsers(companyId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT id, company_id AS "companyId", name, email, role, title, department_name AS department, status
         FROM users WHERE company_id = $1 ORDER BY created_at ASC`,
        [companyId]
      );
      return rows;
    }
    return memoryStore.users
      .filter((u) => u.companyId === companyId)
      .map(sanitizeUser);
  },

  async createUser(companyId, { name, email, password, role, title, department }) {
    const storage = await getStorageMode();
    const id = `usr_${Date.now()}`;
    const passwordHash = await bcrypt.hash(password || "TempPass@2026", 10);

    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `INSERT INTO users (id, company_id, name, email, password_hash, role, title, department_name, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'Active')
         RETURNING id, company_id AS "companyId", name, email, role, title, department_name AS department, status`,
        [id, companyId, name, email, passwordHash, role, title || "Team Member", department || "Operations"]
      );
      return rows[0];
    }
    if (memoryStore.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) {
      const err = new Error("Email already exists");
      err.code = "23505";
      throw err;
    }
    const newUser = {
      id,
      companyId,
      name,
      email,
      passwordHash,
      role,
      title: title || "Team Member",
      department: department || "Operations",
      status: "Active",
    };
    memoryStore.users.push(newUser);
    return sanitizeUser(newUser);
  },

  async updateUserRole(companyId, userId, role) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `UPDATE users SET role = $3, updated_at = NOW()
         WHERE id = $1 AND company_id = $2
         RETURNING id, company_id AS "companyId", name, email, role, title, department_name AS department, status`,
        [userId, companyId, role]
      );
      return rows[0] || null;
    }
    const user = memoryStore.users.find(
      (u) => u.id === userId && u.companyId === companyId
    );
    if (!user) return null;
    user.role = role;
    return sanitizeUser(user);
  },

  async listMeetings(companyId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT m.id, m.company_id AS "companyId", m.title, m.department_name AS department,
                m.project, m.meeting_date AS date, m.duration_minutes AS "durationMinutes",
                m.status, m.source, m.decisions_json AS decisions,
                m.unresolved_issues_json AS "unresolvedIssues",
                m.postponed_items_json AS "postponedItems",
                ms.summary_json AS summary,
                t.segments_json AS "transcriptPreview"
         FROM meetings m
         LEFT JOIN meeting_summaries ms ON ms.meeting_id = m.id AND ms.company_id = m.company_id
         LEFT JOIN transcripts t ON t.meeting_id = m.id AND t.company_id = m.company_id
         WHERE m.company_id = $1
         ORDER BY m.meeting_date DESC`,
        [companyId]
      );
      return rows;
    }
    return memoryStore.meetings
      .filter((m) => m.companyId === companyId)
      .sort((a, b) => new Date(b.date) - new Date(a.date));
  },

  async getMeetingById(companyId, meetingId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT m.id, m.company_id AS "companyId", m.title, m.department_name AS department,
                m.project, m.meeting_date AS date, m.duration_minutes AS "durationMinutes",
                m.status, m.source, m.decisions_json AS decisions,
                m.unresolved_issues_json AS "unresolvedIssues",
                m.postponed_items_json AS "postponedItems",
                ms.summary_json AS summary,
                t.segments_json AS "transcriptPreview"
         FROM meetings m
         LEFT JOIN meeting_summaries ms ON ms.meeting_id = m.id AND ms.company_id = m.company_id
         LEFT JOIN transcripts t ON t.meeting_id = m.id AND t.company_id = m.company_id
         WHERE m.id = $1 AND m.company_id = $2 LIMIT 1`,
        [meetingId, companyId]
      );
      return rows[0] || null;
    }
    return (
      memoryStore.meetings.find(
        (m) => m.id === meetingId && m.companyId === companyId
      ) || null
    );
  },

  async createMeeting(companyId, userId, payload) {
    const storage = await getStorageMode();
    const id = `mtg_${Date.now()}`;
    const meetingDate = payload.date || new Date().toISOString();

    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `INSERT INTO meetings (id, company_id, department_name, title, project, meeting_date, duration_minutes, status, source, created_by_user_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING id, company_id AS "companyId", title, department_name AS department, project, meeting_date AS date, duration_minutes AS "durationMinutes", status, source`,
        [
          id,
          companyId,
          payload.department || "Operations",
          payload.title,
          payload.project || "",
          meetingDate,
          payload.durationMinutes || 0,
          payload.status || "Completed",
          payload.source || "API",
          userId,
        ]
      );
      return rows[0];
    }

    const mtg = {
      id,
      companyId,
      title: payload.title,
      department: payload.department || "Operations",
      project: payload.project || "",
      date: meetingDate,
      durationMinutes: payload.durationMinutes || 0,
      status: payload.status || "Completed",
      source: payload.source || "API",
      participants: payload.participants || [],
      decisions: payload.decisions || [],
      unresolvedIssues: [],
      postponedItems: [],
      summary: null,
      transcriptPreview: [],
    };
    memoryStore.meetings.unshift(mtg);
    return mtg;
  },

  async deleteMeeting(companyId, meetingId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rowCount } = await pool.query(
        `DELETE FROM meetings WHERE id = $1 AND company_id = $2`,
        [meetingId, companyId]
      );
      return rowCount > 0;
    }
    const before = memoryStore.meetings.length;
    memoryStore.meetings = memoryStore.meetings.filter(
      (m) => !(m.id === meetingId && m.companyId === companyId)
    );
    return memoryStore.meetings.length < before;
  },

  async upsertSummary(companyId, meetingId, summaryJson) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const meeting = await this.getMeetingById(companyId, meetingId);
      if (!meeting) return null;
      const { rows } = await pool.query(
        `INSERT INTO meeting_summaries (id, company_id, meeting_id, summary_json)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (meeting_id) DO UPDATE SET summary_json = $4, updated_at = NOW()
         RETURNING summary_json AS summary`,
        [`sum_${meetingId}`, companyId, meetingId, JSON.stringify(summaryJson)]
      );
      return rows[0].summary;
    }
    const mtg = memoryStore.meetings.find(
      (m) => m.id === meetingId && m.companyId === companyId
    );
    if (!mtg) return null;
    mtg.summary = summaryJson;
    return mtg.summary;
  },

  async listActionItems(companyId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT id, company_id AS "companyId", meeting_id AS "meetingId", meeting_title AS "meetingTitle",
                assignee_name AS assignee, department_name AS department, title, description,
                deadline_at AS deadline, deadline_label AS "deadlineLabel", priority, status
         FROM action_items WHERE company_id = $1 ORDER BY created_at DESC`,
        [companyId]
      );
      return rows;
    }
    return memoryStore.actionItems.filter((t) => t.companyId === companyId);
  },

  async createActionItem(companyId, payload) {
    const storage = await getStorageMode();
    const id = `tsk_${Date.now()}`;
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `INSERT INTO action_items (id, company_id, meeting_id, meeting_title, assignee_name, department_name, title, description, deadline_label, priority, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING id, company_id AS "companyId", meeting_id AS "meetingId", meeting_title AS "meetingTitle",
                   assignee_name AS assignee, department_name AS department, title, description,
                   deadline_label AS "deadlineLabel", priority, status`,
        [
          id,
          companyId,
          payload.meetingId || null,
          payload.meetingTitle || "Manual Entry",
          payload.assignee || "Not specified",
          payload.department || "Operations",
          payload.title,
          payload.description || "",
          payload.deadlineLabel || "Needs confirmation",
          payload.priority || "Medium",
          payload.status || "Pending",
        ]
      );
      return rows[0];
    }
    const item = {
      id,
      companyId,
      meetingId: payload.meetingId || null,
      meetingTitle: payload.meetingTitle || "Manual Entry",
      assignee: payload.assignee || "Not specified",
      department: payload.department || "Operations",
      title: payload.title,
      description: payload.description || "",
      deadlineLabel: payload.deadlineLabel || "Needs confirmation",
      priority: payload.priority || "Medium",
      status: payload.status || "Pending",
    };
    memoryStore.actionItems.unshift(item);
    return item;
  },

  async updateActionItem(companyId, taskId, patch) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const existing = (await this.listActionItems(companyId)).find(
        (t) => t.id === taskId
      );
      if (!existing) return null;
      const { rows } = await pool.query(
        `UPDATE action_items
         SET title = $3, description = $4, assignee_name = $5, deadline_label = $6, priority = $7, status = $8, updated_at = NOW()
         WHERE id = $1 AND company_id = $2
         RETURNING id, company_id AS "companyId", meeting_id AS "meetingId", meeting_title AS "meetingTitle",
                   assignee_name AS assignee, department_name AS department, title, description,
                   deadline_label AS "deadlineLabel", priority, status`,
        [
          taskId,
          companyId,
          patch.title ?? existing.title,
          patch.description ?? existing.description,
          patch.assignee ?? existing.assignee,
          patch.deadlineLabel ?? existing.deadlineLabel,
          patch.priority ?? existing.priority,
          patch.status ?? existing.status,
        ]
      );
      return rows[0] || null;
    }
    const item = memoryStore.actionItems.find(
      (t) => t.id === taskId && t.companyId === companyId
    );
    if (!item) return null;
    Object.assign(item, patch);
    return item;
  },

  async deleteActionItem(companyId, taskId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rowCount } = await pool.query(
        `DELETE FROM action_items WHERE id = $1 AND company_id = $2`,
        [taskId, companyId]
      );
      return rowCount > 0;
    }
    const before = memoryStore.actionItems.length;
    memoryStore.actionItems = memoryStore.actionItems.filter(
      (t) => !(t.id === taskId && t.companyId === companyId)
    );
    return memoryStore.actionItems.length < before;
  },

  async listEmailDrafts(companyId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT id, company_id AS "companyId", meeting_id AS "meetingId", meeting_title AS "meetingTitle",
                subject, body, recipients_json AS recipients, status, provider, updated_at AS "updatedAt"
         FROM email_drafts WHERE company_id = $1 ORDER BY updated_at DESC`,
        [companyId]
      );
      return rows;
    }
    return memoryStore.emailDrafts.filter((d) => d.companyId === companyId);
  },

  async createEmailDraft(companyId, payload) {
    const storage = await getStorageMode();
    const id = `eml_${Date.now()}`;
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `INSERT INTO email_drafts (id, company_id, meeting_id, meeting_title, subject, body, recipients_json, status, provider)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'Draft (Approval Required)','Not Sent')
         RETURNING id, company_id AS "companyId", meeting_id AS "meetingId", meeting_title AS "meetingTitle",
                   subject, body, recipients_json AS recipients, status, provider, updated_at AS "updatedAt"`,
        [
          id,
          companyId,
          payload.meetingId || null,
          payload.meetingTitle || "",
          payload.subject,
          payload.body,
          JSON.stringify(payload.recipients || []),
        ]
      );
      return rows[0];
    }
    const draft = {
      id,
      companyId,
      meetingId: payload.meetingId || null,
      meetingTitle: payload.meetingTitle || "",
      subject: payload.subject,
      body: payload.body,
      recipients: payload.recipients || [],
      status: "Draft (Approval Required)",
      provider: "Not Sent",
      updatedAt: new Date().toISOString(),
    };
    memoryStore.emailDrafts.unshift(draft);
    return draft;
  },

  async listIntegrations(companyId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT provider_key AS id, name, category, status, config_json AS config
         FROM integrations WHERE company_id = $1 ORDER BY name ASC`,
        [companyId]
      );
      return rows;
    }
    return memoryStore.integrations.filter((i) => i.companyId === companyId);
  },

  async updateIntegrationConfig(companyId, providerKey, config) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `UPDATE integrations
         SET config_json = $3, status = 'Configuration Saved (OAuth Pending)', updated_at = NOW()
         WHERE company_id = $1 AND provider_key = $2
         RETURNING provider_key AS id, name, category, status, config_json AS config`,
        [companyId, providerKey, JSON.stringify(config)]
      );
      return rows[0] || null;
    }
    const item = memoryStore.integrations.find(
      (i) => i.companyId === companyId && i.id === providerKey
    );
    if (!item) return null;
    item.config = config;
    item.status = "Configuration Saved (OAuth Pending)";
    return item;
  },

  async getIntegrationWithToken(companyId, providerKey) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT provider_key AS id, name, status, token_encrypted AS "tokenEncrypted"
         FROM integrations WHERE company_id = $1 AND provider_key = $2 LIMIT 1`,
        [companyId, providerKey]
      );
      return rows[0] || null;
    }
    return (
      memoryStore.integrations.find(
        (i) => i.companyId === companyId && i.id === providerKey
      ) || null
    );
  },

  async markIntegrationConnected(companyId, providerKey, encryptedToken) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `UPDATE integrations
         SET status = 'Connected', token_encrypted = $3, updated_at = NOW()
         WHERE company_id = $1 AND provider_key = $2
         RETURNING provider_key AS id, name, category, status`,
        [companyId, providerKey, encryptedToken]
      );
      return rows[0] || null;
    }
    const item = memoryStore.integrations.find(
      (i) => i.companyId === companyId && i.id === providerKey
    );
    if (!item) return null;
    item.status = "Connected";
    item.tokenEncrypted = encryptedToken;
    return item;
  },

  async disconnectIntegration(companyId, providerKey) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `UPDATE integrations
         SET status = 'Not Connected', token_encrypted = NULL, updated_at = NOW()
         WHERE company_id = $1 AND provider_key = $2
         RETURNING provider_key AS id, name, category, status`,
        [companyId, providerKey]
      );
      return rows[0] || null;
    }
    const item = memoryStore.integrations.find(
      (i) => i.companyId === companyId && i.id === providerKey
    );
    if (!item) return null;
    item.status = "Not Connected";
    delete item.tokenEncrypted;
    return item;
  },

  async getEmailDraftById(companyId, draftId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT id, company_id AS "companyId", meeting_id AS "meetingId", meeting_title AS "meetingTitle",
                subject, body, recipients_json AS recipients, status, provider
         FROM email_drafts WHERE id = $1 AND company_id = $2 LIMIT 1`,
        [draftId, companyId]
      );
      return rows[0] || null;
    }
    return (
      memoryStore.emailDrafts.find(
        (d) => d.id === draftId && d.companyId === companyId
      ) || null
    );
  },

  async markEmailSent(companyId, draftId, provider, approvedByUserId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `UPDATE email_drafts
         SET status = $3, provider = $4, approved_by_user_id = $5, sent_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND company_id = $2
         RETURNING id, status, provider, sent_at AS "sentAt"`,
        [draftId, companyId, `Sent via ${provider}`, provider, approvedByUserId]
      );
      return rows[0] || null;
    }
    const draft = memoryStore.emailDrafts.find(
      (d) => d.id === draftId && d.companyId === companyId
    );
    if (!draft) return null;
    draft.status = `Sent via ${provider}`;
    draft.provider = provider;
    draft.sentAt = new Date().toISOString();
    return draft;
  },

  async listAuditLogs(companyId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT id, created_at AS timestamp, actor_name AS actor, actor_role AS role, action, target, detail
         FROM audit_logs WHERE company_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [companyId]
      );
      return rows;
    }
    return memoryStore.auditLogs.filter((l) => l.companyId === companyId);
  },

  async listRecordings(companyId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT id, company_id AS "companyId", meeting_id AS "meetingId",
                recording_type AS "recordingType", audio_file_location AS "audioFileLocation",
                video_file_location AS "videoFileLocation", duration_seconds AS "durationSeconds",
                processing_status AS "processingStatus", retention_expires_at AS "retentionExpiresAt",
                created_at AS "createdAt"
         FROM recordings WHERE company_id = $1 ORDER BY created_at DESC`,
        [companyId]
      );
      return rows;
    }
    return memoryStore.recordings.filter((r) => r.companyId === companyId);
  },

  async getRecordingById(companyId, recordingId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `SELECT id, company_id AS "companyId", meeting_id AS "meetingId",
                recording_type AS "recordingType", audio_file_location AS "audioFileLocation",
                video_file_location AS "videoFileLocation", duration_seconds AS "durationSeconds",
                processing_status AS "processingStatus", retention_expires_at AS "retentionExpiresAt",
                created_at AS "createdAt"
         FROM recordings WHERE id = $1 AND company_id = $2 LIMIT 1`,
        [recordingId, companyId]
      );
      return rows[0] || null;
    }
    return (
      memoryStore.recordings.find(
        (r) => r.id === recordingId && r.companyId === companyId
      ) || null
    );
  },

  async createRecording(companyId, payload) {
    const storage = await getStorageMode();
    const id = payload.id || `rec_${Date.now()}`;
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `INSERT INTO recordings (id, company_id, meeting_id, recording_type, audio_file_location, video_file_location, duration_seconds, processing_status, retention_expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING id, company_id AS "companyId", meeting_id AS "meetingId",
                   recording_type AS "recordingType", audio_file_location AS "audioFileLocation",
                   video_file_location AS "videoFileLocation", duration_seconds AS "durationSeconds",
                   processing_status AS "processingStatus", retention_expires_at AS "retentionExpiresAt",
                   created_at AS "createdAt"`,
        [
          id,
          companyId,
          payload.meetingId || null,
          payload.recordingType || "audio_only",
          payload.audioFileLocation || null,
          payload.videoFileLocation || null,
          payload.durationSeconds || 0,
          payload.processingStatus || "stored",
          payload.retentionExpiresAt || null,
        ]
      );
      return { ...rows[0], fileName: payload.fileName, sizeBytes: payload.sizeBytes };
    }
    const record = {
      id,
      companyId,
      meetingId: payload.meetingId || null,
      recordingType: payload.recordingType || "audio_only",
      audioFileLocation: payload.audioFileLocation || null,
      videoFileLocation: payload.videoFileLocation || null,
      fileName: payload.fileName,
      sizeBytes: payload.sizeBytes || 0,
      durationSeconds: payload.durationSeconds || 0,
      processingStatus: payload.processingStatus || "stored",
      retentionExpiresAt: payload.retentionExpiresAt || null,
      createdAt: new Date().toISOString(),
    };
    memoryStore.recordings.unshift(record);
    return record;
  },

  async deleteRecording(companyId, recordingId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `DELETE FROM recordings WHERE id = $1 AND company_id = $2
         RETURNING id, audio_file_location AS "audioFileLocation", video_file_location AS "videoFileLocation"`,
        [recordingId, companyId]
      );
      return rows[0] || null;
    }
    const idx = memoryStore.recordings.findIndex(
      (r) => r.id === recordingId && r.companyId === companyId
    );
    if (idx === -1) return null;
    const [removed] = memoryStore.recordings.splice(idx, 1);
    return removed;
  },

  async purgeExpiredRecordings(companyId) {
    const storage = await getStorageMode();
    if (storage.mode === "postgresql") {
      const { rows } = await pool.query(
        `DELETE FROM recordings
         WHERE company_id = $1 AND retention_expires_at IS NOT NULL AND retention_expires_at < NOW()
         RETURNING id, audio_file_location AS "audioFileLocation", video_file_location AS "videoFileLocation"`,
        [companyId]
      );
      return rows;
    }
    const now = Date.now();
    const expired = memoryStore.recordings.filter(
      (r) =>
        r.companyId === companyId &&
        r.retentionExpiresAt &&
        new Date(r.retentionExpiresAt).getTime() < now
    );
    memoryStore.recordings = memoryStore.recordings.filter(
      (r) => !expired.includes(r)
    );
    return expired;
  },

  async createAuditLog(companyId, { actorName, actorRole, userId, action, target, detail, ipAddress }) {
    const storage = await getStorageMode();
    const id = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    if (storage.mode === "postgresql") {
      await pool.query(
        `INSERT INTO audit_logs (id, company_id, actor_user_id, actor_name, actor_role, action, target, detail, ip_address)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [id, companyId, userId || null, actorName, actorRole, action, target, detail || "", ipAddress || ""]
      );
      return;
    }
    memoryStore.auditLogs.unshift({
      id,
      companyId,
      timestamp: new Date().toISOString(),
      actor: actorName,
      role: actorRole,
      action,
      target,
      detail: detail || "",
    });
  },
};
