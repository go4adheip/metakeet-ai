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
}

export const apiClient = new ApiClient();
