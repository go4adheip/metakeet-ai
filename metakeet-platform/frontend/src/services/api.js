function normalizeApiBase(rawValue) {
  const trimmed = String(rawValue || "/api").trim().replace(/\/+$/, "");
  if (!trimmed) return "/api";
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (!parsed.pathname || parsed.pathname === "/") {
        return `${parsed.origin}/api`;
      }
      return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

const API_BASE = normalizeApiBase(import.meta.env.VITE_API_BASE_URL);

export function getApiBaseUrl() {
  if (typeof window === "undefined") return API_BASE;
  if (/^https?:\/\//i.test(API_BASE)) return API_BASE;
  return `${window.location.origin}${API_BASE.startsWith("/") ? "" : "/"}${API_BASE}`;
}

export function getBackendOrigin() {
  if (typeof window === "undefined") return "";
  if (/^https?:\/\//i.test(API_BASE)) {
    try {
      return new URL(API_BASE).origin;
    } catch {
      return window.location.origin;
    }
  }
  return window.location.origin;
}

const SESSION_CACHE_KEY = "metakeet_v2_session_cache";

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err?.name === "AbortError") {
      const timeoutErr = new Error(
        "Request timed out while waiting for the backend server. If the server is waking up from inactivity (Render free tier can take 30–60 seconds), please wait a moment and try again."
      );
      timeoutErr.name = "TimeoutError";
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

class PlatformApi {
  constructor() {
    this.token =
      typeof window !== "undefined"
        ? window.localStorage.getItem("metakeet_v2_token")
        : null;
  }

  getCachedSession() {
    if (typeof window === "undefined" || !this.token) return null;
    try {
      const raw = window.localStorage.getItem(SESSION_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed?.user?.id && parsed?.company?.id) return parsed;
    } catch {
      // Ignore malformed cache
    }
    return null;
  }

  setCachedSession(user, company) {
    if (typeof window === "undefined") return;
    if (user && company) {
      window.localStorage.setItem(
        SESSION_CACHE_KEY,
        JSON.stringify({
          user: {
            id: user.id,
            companyId: user.companyId,
            name: user.name,
            email: user.email,
            role: user.role,
            title: user.title,
            status: user.status,
          },
          company: {
            id: company.id,
            name: company.name,
            domain: company.domain,
            industry: company.industry,
            planName: company.planName,
            retentionDays: company.retentionDays,
            settings: company.settings,
          },
        })
      );
    } else {
      window.localStorage.removeItem(SESSION_CACHE_KEY);
    }
  }

  setToken(token) {
    this.token = token;
    if (typeof window !== "undefined") {
      if (token) {
        window.localStorage.setItem("metakeet_v2_token", token);
      } else {
        window.localStorage.removeItem("metakeet_v2_token");
        window.localStorage.removeItem(SESSION_CACHE_KEY);
      }
    }
  }

  async request(
    path,
    {
      method = "GET",
      body,
      timeoutMs = 20000,
      retryOnTimeout = false,
      retryTimeoutMs = 35000,
      onSlow = null,
      slowThresholdMs = 4000,
    } = {}
  ) {
    let slowTimer = null;
    if (typeof onSlow === "function") {
      slowTimer = setTimeout(() => {
        try {
          onSlow();
        } catch {
          // Ignore UI notification callback errors
        }
      }, slowThresholdMs);
    }

    const execute = async (attemptTimeoutMs) => {
      const res = await fetchWithTimeout(
        `${API_BASE}${path}`,
        {
          method,
          headers: {
            "Content-Type": "application/json",
            ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        },
        attemptTimeoutMs
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.message || data.error || `HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return data;
    };

    try {
      return await execute(timeoutMs);
    } catch (err) {
      const canRetry =
        retryOnTimeout &&
        String(method).toUpperCase() === "GET" &&
        (err?.isTimeout || err?.name === "TimeoutError");
      if (!canRetry) throw err;
      if (typeof onSlow === "function") {
        try {
          onSlow({ retrying: true });
        } catch {
          // Ignore UI notification callback errors
        }
      }
      return await execute(retryTimeoutMs);
    } finally {
      if (slowTimer) clearTimeout(slowTimer);
    }
  }

  async uploadForm(path, formData, { timeoutMs = 180000 } = {}) {
    const res = await fetchWithTimeout(
      `${API_BASE}${path}`,
      {
        method: "POST",
        headers: {
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
        body: formData,
      },
      timeoutMs
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || data.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async health(timeoutMs = 12000) {
    const res = await fetchWithTimeout(`${API_BASE}/health`, {}, timeoutMs);
    const data = await res.json().catch(() => null);
    if (!data || typeof data.postgresql !== "object") {
      throw new Error(
        "Backend API unreachable or returned non-JSON. Verify VITE_API_BASE_URL points to your Render /api endpoint."
      );
    }
    if (!res.ok && !data.postgresql) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }
  register(payload) {
    return this.request("/auth/register", { method: "POST", body: payload });
  }
  login(payload, opts = {}) {
    return this.request("/auth/login", { method: "POST", body: payload, ...opts });
  }
  me(timeoutMs = 15000, opts = {}) {
    return this.request("/auth/me", { timeoutMs, ...opts });
  }

  // Dashboard & Team Analytics
  getDashboardAnalytics() {
    return this.request("/meetings/analytics/dashboard");
  }
  getTeamAnalytics(days = 30) {
    return this.request(`/meetings/analytics/team?days=${days}`);
  }

  // Universal Voice-to-Text
  getVoiceStatus() {
    return this.request("/voice-to-text/status");
  }
  listVoiceNotes() {
    return this.request("/voice-to-text/notes");
  }
  saveVoiceNote(payload) {
    return this.request("/voice-to-text/notes", { method: "POST", body: payload });
  }
  deleteVoiceNote(id) {
    return this.request(`/voice-to-text/notes/${id}`, { method: "DELETE" });
  }
  transcribeAudioFile(formData) {
    return this.uploadForm("/voice-to-text/transcribe", formData);
  }

  // Meetings & Transcripts
  listMeetings() {
    return this.request("/meetings");
  }
  getMeeting(id) {
    return this.request(`/meetings/${id}`);
  }
  createMeeting(payload) {
    return this.request("/meetings", { method: "POST", body: payload });
  }
  processMeeting(id, payload = {}) {
    return this.request(`/meetings/${id}/process`, { method: "POST", body: payload });
  }
  deleteMeeting(id) {
    return this.request(`/meetings/${id}`, { method: "DELETE" });
  }
  listTranscripts() {
    return this.request("/transcripts");
  }
  saveTranscript(meetingId, payload) {
    return this.request(`/transcripts/${meetingId}`, { method: "PUT", body: payload });
  }

  // Audio & Video Media Intelligence
  listRecordings() {
    return this.request("/media/recordings");
  }
  uploadRecording(formData) {
    return this.uploadForm("/media/recordings/upload", formData);
  }
  deleteRecording(id) {
    return this.request(`/media/recordings/${id}`, { method: "DELETE" });
  }
  purgeExpiredRecordings() {
    return this.request("/media/recordings/purge-expired", { method: "POST" });
  }
  extractScreenOcr(formData) {
    return this.uploadForm("/media/screen-ocr", formData);
  }

  // Summaries & Meeting Memory
  listSummaries() {
    return this.request("/summaries");
  }
  saveSummary(meetingId, payload) {
    return this.request(`/summaries/${meetingId}`, { method: "PUT", body: payload });
  }
  generateSummary(meetingId) {
    return this.request(`/summaries/${meetingId}/generate`, { method: "POST" });
  }
  compareMeetings(currentId, baselineId) {
    return this.request(
      `/meeting-memory/compare?currentId=${encodeURIComponent(currentId)}&baselineId=${encodeURIComponent(baselineId)}`
    );
  }
  searchMemory(q) {
    return this.request(`/meeting-memory/search?q=${encodeURIComponent(q || "")}`);
  }

  // Action Items & Commitment Tracker
  listActionItems(filters = {}) {
    const qs = new URLSearchParams();
    Object.entries(filters || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        qs.set(k, String(v).trim());
      }
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return this.request(`/action-items${suffix}`);
  }
  createActionItem(payload) {
    return this.request("/action-items", { method: "POST", body: payload });
  }
  updateActionItem(id, payload) {
    return this.request(`/action-items/${id}`, { method: "PATCH", body: payload });
  }
  deleteActionItem(id) {
    return this.request(`/action-items/${id}`, { method: "DELETE" });
  }
  getCommitmentsSummary() {
    return this.request("/action-items/commitments/summary");
  }

  // AI Writer & Email Center
  composeDocument(payload) {
    return this.request("/ai-writer/compose", { method: "POST", body: payload });
  }
  listEmailDrafts() {
    return this.request("/email-center/drafts");
  }
  createEmailDraft(payload) {
    return this.request("/email-center/drafts", { method: "POST", body: payload });
  }
  updateEmailDraft(id, payload) {
    return this.request(`/email-center/drafts/${id}`, { method: "PATCH", body: payload });
  }
  sendEmailDraft(id, payload) {
    return this.request(`/email-center/drafts/${id}/send`, { method: "POST", body: payload });
  }

  // Company Management, Integrations & Audit Logs
  getCompanyWorkspace() {
    return this.request("/company");
  }
  getCompanySubscription() {
    return this.request("/company/subscription");
  }
  updateCompany(payload) {
    return this.request("/company", { method: "PATCH", body: payload });
  }
  createDepartment(payload) {
    return this.request("/company/departments", { method: "POST", body: payload });
  }
  createUser(payload) {
    return this.request("/company/users", { method: "POST", body: payload });
  }
  updateUserRole(userId, role) {
    return this.request(`/company/users/${userId}/role`, {
      method: "PATCH",
      body: { role },
    });
  }
  getAuditLogs() {
    return this.request("/company/audit-logs");
  }
  listIntegrations() {
    return this.request("/integrations");
  }
  saveIntegrationConfig(providerKey, config) {
    return this.request(`/integrations/${providerKey}`, {
      method: "PUT",
      body: config,
    });
  }
  getOAuthAuthorizeUrl(providerKey) {
    return this.request(`/integrations/oauth/${providerKey}/authorize-url`);
  }
  disconnectIntegration(providerKey) {
    return this.request(`/integrations/${providerKey}/disconnect`, {
      method: "POST",
    });
  }

  getTeamsManifest(origin) {
    return this.request(
      `/integrations/teams/manifest?origin=${encodeURIComponent(origin || "")}`
    );
  }

  getTeamsStatus(opts = {}) {
    return this.request("/teams/status", {
      timeoutMs: 35000,
      retryOnTimeout: true,
      retryTimeoutMs: 45000,
      ...opts,
    });
  }

  getTeamsMeetings(opts = {}) {
    return this.request("/teams/meetings", {
      timeoutMs: 45000,
      retryOnTimeout: true,
      retryTimeoutMs: 45000,
      ...opts,
    });
  }

  syncTeamsMeetings(payload = { includeTranscripts: true }, opts = {}) {
    return this.request("/teams/sync", {
      method: "POST",
      body: payload,
      timeoutMs: 90000,
      ...opts,
    });
  }

  importTeamsMeeting(payload, opts = {}) {
    return this.request("/teams/meetings/import", {
      method: "POST",
      body: payload,
      timeoutMs: 45000,
      ...opts,
    });
  }

  // Desktop Companion & n8n Automation
  getUpcomingTeamsMeetings(windowMinutes = 15) {
    return this.request(`/automation/upcoming-meetings?windowMinutes=${windowMinutes}`);
  }

  listPendingMeetingTriggers() {
    return this.request("/automation/triggers/pending");
  }

  createMeetingTrigger(payload) {
    return this.request("/automation/triggers", {
      method: "POST",
      body: payload,
    });
  }

  updateMeetingTriggerStatus(id, payload) {
    return this.request(`/automation/triggers/${id}/status`, {
      method: "PATCH",
      body: payload,
    });
  }
}

export const platformApi = new PlatformApi();
