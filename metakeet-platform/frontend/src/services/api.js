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

class PlatformApi {
  constructor() {
    this.token =
      typeof window !== "undefined"
        ? window.localStorage.getItem("metakeet_v2_token")
        : null;
  }

  setToken(token) {
    this.token = token;
    if (typeof window !== "undefined") {
      if (token) window.localStorage.setItem("metakeet_v2_token", token);
      else window.localStorage.removeItem("metakeet_v2_token");
    }
  }

  async request(path, { method = "GET", body } = {}) {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || data.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async uploadForm(path, formData) {
    const res = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: {
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: formData,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || data.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async health() {
    const res = await fetch(`${API_BASE}/health`);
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
  login(payload) {
    return this.request("/auth/login", { method: "POST", body: payload });
  }
  me() {
    return this.request("/auth/me");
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
  listActionItems() {
    return this.request("/action-items");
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

  getTeamsStatus() {
    return this.request("/teams/status");
  }

  getTeamsMeetings() {
    return this.request("/teams/meetings");
  }

  syncTeamsMeetings(payload = { includeTranscripts: true }) {
    return this.request("/teams/sync", {
      method: "POST",
      body: payload,
    });
  }

  importTeamsMeeting(payload) {
    return this.request("/teams/meetings/import", {
      method: "POST",
      body: payload,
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
