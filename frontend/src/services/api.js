const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

class ApiClient {
  constructor() {
    this.token =
      typeof window !== "undefined"
        ? window.localStorage.getItem("metakeet_token")
        : null;
  }

  setToken(token) {
    this.token = token;
    if (typeof window !== "undefined") {
      if (token) window.localStorage.setItem("metakeet_token", token);
      else window.localStorage.removeItem("metakeet_token");
    }
  }

  async request(path, { method = "GET", body } = {}) {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || data.message || `HTTP ${res.status}`);
    }
    return data;
  }

  health() {
    return this.request("/health");
  }

  demoLogin(email) {
    return this.request("/auth/demo-login", {
      method: "POST",
      body: { email },
    });
  }

  getMeetings() {
    return this.request("/meetings");
  }

  createActionItem(payload) {
    return this.request("/action-items", { method: "POST", body: payload });
  }

  updateActionItem(id, patch) {
    return this.request(`/action-items/${id}`, { method: "PATCH", body: patch });
  }

  deleteActionItem(id) {
    return this.request(`/action-items/${id}`, { method: "DELETE" });
  }

  getVoiceToTextStatus() {
    return this.request("/voice-to-text/status");
  }

  transcribeVoicePayload(payload) {
    return this.request("/voice-to-text/transcribe", {
      method: "POST",
      body: payload,
    });
  }

  analyzeIntelligence(payload) {
    return this.request("/intelligence/analyze", {
      method: "POST",
      body: payload,
    });
  }

  composeWriting(payload) {
    return this.request("/ai-writing/compose", {
      method: "POST",
      body: payload,
    });
  }

  compareMeetingMemory(currentId, baselineId) {
    return this.request(
      `/meeting-memory/compare?currentId=${encodeURIComponent(
        currentId
      )}&baselineId=${encodeURIComponent(baselineId)}`
    );
  }

  getCommitmentSummary() {
    return this.request("/commitments/summary");
  }

  getRecordings() {
    return this.request("/intelligence/recordings");
  }

  async uploadRecording(file, { meetingId, recordingType, durationSeconds, consentGiven }) {
    const form = new FormData();
    form.append("media", file);
    if (meetingId) form.append("meetingId", meetingId);
    form.append("recordingType", recordingType || "audio_only");
    form.append("durationSeconds", String(durationSeconds || 0));
    form.append("consentGiven", String(Boolean(consentGiven)));

    const res = await fetch(`${API_BASE_URL}/intelligence/recordings/upload`, {
      method: "POST",
      headers: {
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  deleteRecording(id) {
    return this.request(`/intelligence/recordings/${id}`, { method: "DELETE" });
  }

  extractScreenFrame({ timestampLabel, consentGiven, demoMode = true }) {
    return this.request("/intelligence/screen-frame", {
      method: "POST",
      body: { timestampLabel, consentGiven, demoMode },
    });
  }

  saveMeetingSummary(meetingId, summaryJson) {
    return this.request(`/meetings/${encodeURIComponent(meetingId)}/summary`, {
      method: "PUT",
      body: summaryJson,
    });
  }

  searchMeetingMemory(query) {
    return this.request(
      `/meeting-memory/search?q=${encodeURIComponent(query || "")}`
    );
  }

  saveIntegrationConfig(providerKey, config) {
    return this.request(`/integrations/${encodeURIComponent(providerKey)}`, {
      method: "PUT",
      body: config,
    });
  }

  getOAuthAuthorizeUrl(providerKey) {
    return this.request(
      `/integrations/oauth/${encodeURIComponent(providerKey)}/authorize-url`
    );
  }

  sendEmailDraft(draftId, { provider, explicitApproval }) {
    return this.request(`/emails/${encodeURIComponent(draftId)}/send`, {
      method: "POST",
      body: { provider, explicitApproval },
    });
  }

  getSecurityOverview() {
    return this.request("/company/security-overview");
  }

  purgeExpiredRecordings() {
    return this.request("/intelligence/recordings/purge-expired", {
      method: "POST",
    });
  }
}

export const apiClient = new ApiClient();
