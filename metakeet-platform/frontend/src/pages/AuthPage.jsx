import { useState } from "react";
import { AudioLines, Database, Lock, RefreshCw, ShieldCheck } from "lucide-react";
import { usePlatform } from "../context/platformStore";

export function AuthPage() {
  const { signIn, registerWorkspace, health, backendStatus, checkHealth } = usePlatform();
  const [mode, setMode] = useState("login"); // login | register
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [loginForm, setLoginForm] = useState({ email: "", password: "" });
  const [regForm, setRegForm] = useState({
    companyName: "",
    domain: "",
    industry: "",
    adminName: "",
    email: "",
    password: "",
  });

  const pgConnected = Boolean(health?.postgresql?.connected);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await signIn(loginForm);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await registerWorkspace(regForm);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="brand-icon">
            <AudioLines size={22} />
          </div>
          <div>
            <h1>METAKEET AI</h1>
            <p>Personal Demonstration Project · AI Meeting Intelligence</p>
          </div>
        </div>

        <div className="info-banner mb-16">
          <span>
            Standalone personal demo project. Not affiliated with, endorsed by, or an
            official product of any company.
          </span>
        </div>

        <div className={`auth-db-banner ${pgConnected ? "ok" : "warn"}`}>
          <Database size={15} />
          <span>
            {pgConnected
              ? "Workspace service connected — ready to sign in."
              : backendStatus === "waking"
              ? "Workspace server is waking up. You can enter your credentials now."
              : backendStatus === "checking"
              ? "Connecting to workspace service..."
              : `Workspace service unavailable (${
                  health?.postgresql?.error || "API unreachable"
                }). Please retry in a moment.`}
          </span>
          <button type="button" className="icon-btn" onClick={() => checkHealth({ allowRetry: true })} title="Recheck connection">
            <RefreshCw size={13} />
          </button>
        </div>

        <div className="segmented-control full-width mb-16">
          <button
            type="button"
            className={mode === "login" ? "active" : ""}
            onClick={() => {
              setMode("login");
              setError("");
            }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={mode === "register" ? "active" : ""}
            onClick={() => {
              setMode("register");
              setError("");
            }}
          >
            Create Workspace
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}

        {mode === "login" ? (
          <form className="form-stack" onSubmit={handleLogin}>
            <label>
              <span>Email Address (Personal or Work)</span>
              <input
                type="email"
                required
                value={loginForm.email}
                onChange={(e) =>
                  setLoginForm({ ...loginForm, email: e.target.value })
                }
                placeholder="you@company.com or you@outlook.com"
              />
            </label>
            <label>
              <span>Password</span>
              <input
                type="password"
                required
                value={loginForm.password}
                onChange={(e) =>
                  setLoginForm({ ...loginForm, password: e.target.value })
                }
                placeholder="Enter your password"
              />
            </label>
            <button type="submit" className="primary-button full-width" disabled={busy}>
              <Lock size={15} />
              {busy ? "Signing In..." : "Sign In to Workspace"}
            </button>

            {import.meta.env.DEV && (
              <button
                type="button"
                className="secondary-button full-width"
                onClick={() =>
                  setLoginForm({
                    email: "admin@metakeet.ai",
                    password: "MetakeetUser@2026",
                  })
                }
              >
                Fill Initial PostgreSQL Login (admin@metakeet.ai)
              </button>
            )}
          </form>
        ) : (
          <form className="form-stack" onSubmit={handleRegister}>
            <div className="form-two-col">
              <label>
                <span>Workspace Name</span>
                <input
                  type="text"
                  required
                  value={regForm.companyName}
                  onChange={(e) =>
                    setRegForm({ ...regForm, companyName: e.target.value })
                  }
                  placeholder="METAKEET Demo Workspace"
                />
              </label>
              <label>
                <span>Workspace Domain</span>
                <input
                  type="text"
                  required
                  value={regForm.domain}
                  onChange={(e) =>
                    setRegForm({ ...regForm, domain: e.target.value })
                  }
                  placeholder="demo.metakeet.local"
                />
              </label>
            </div>
            <label>
              <span>Category / Purpose (Optional)</span>
              <input
                type="text"
                value={regForm.industry}
                onChange={(e) =>
                  setRegForm({ ...regForm, industry: e.target.value })
                }
                placeholder="Personal Demo, Research, Portfolio..."
              />
            </label>
            <div className="form-two-col">
              <label>
                <span>Administrator Name</span>
                <input
                  type="text"
                  required
                  value={regForm.adminName}
                  onChange={(e) =>
                    setRegForm({ ...regForm, adminName: e.target.value })
                  }
                  placeholder="Full Name"
                />
              </label>
              <label>
                <span>Personal or Team Email</span>
                <input
                  type="email"
                  required
                  value={regForm.email}
                  onChange={(e) =>
                    setRegForm({ ...regForm, email: e.target.value })
                  }
                  placeholder="you@company.com or you@outlook.com"
                />
              </label>
            </div>
            <label>
              <span>Password (minimum 8 characters)</span>
              <input
                type="password"
                required
                minLength={8}
                value={regForm.password}
                onChange={(e) =>
                  setRegForm({ ...regForm, password: e.target.value })
                }
                placeholder="Create strong password"
              />
            </label>
            <button type="submit" className="primary-button full-width" disabled={busy}>
              <ShieldCheck size={15} />
              {busy ? "Creating Workspace..." : "Create Workspace"}
            </button>
            <button
              type="button"
              className="secondary-button full-width"
              onClick={() =>
                setRegForm((prev) => ({
                  ...prev,
                  companyName: "METAKEET Demo Workspace",
                  domain: "demo.metakeet.local",
                  industry: "Personal Demo",
                }))
              }
            >
              Fill Neutral Demo Workspace Details
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
