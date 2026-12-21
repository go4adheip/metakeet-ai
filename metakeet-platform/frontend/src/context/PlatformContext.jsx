import { useCallback, useEffect, useRef, useState } from "react";
import { PlatformContext } from "./platformStore";
import { getApiBaseUrl, platformApi } from "../services/api";

export function PlatformProvider({ children }) {
  const [activePage, setActivePage] = useState(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("oauthConnected") || params.get("oauthError")) {
        return "Integrations";
      }
    }
    return "Dashboard";
  });
  const initialSession = (() => platformApi.getCachedSession())();
  const [user, setUser] = useState(() => initialSession?.user || null);
  const [company, setCompany] = useState(() => initialSession?.company || null);
  const [sessionValidating, setSessionValidating] = useState(() => Boolean(platformApi.token));
  // Never block the login screen or cached workspace shell behind health checks.
  const [authLoading, setAuthLoading] = useState(
    () => Boolean(platformApi.token && !initialSession)
  );
  const [health, setHealth] = useState({ status: "checking", postgresql: null });
  const [backendStatus, setBackendStatus] = useState("checking"); // checking | waking | connected | unreachable
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingMeetingTrigger, setPendingMeetingTrigger] = useState(null);
  const [teamsMonitorState, setTeamsMonitorState] = useState(null);
  const [autoCallEvent, setAutoCallEvent] = useState(null);
  const [autoRecordTeamsCalls, setAutoRecordTeamsCallsState] = useState(() => {
    if (typeof window === "undefined") return true;
    const saved = window.localStorage.getItem("metakeet_auto_record_teams");
    return saved === null ? true : saved === "true";
  });
  const prevInCallRef = useRef(false);

  const setAutoRecordTeamsCalls = (enabled) => {
    const val = Boolean(enabled);
    setAutoRecordTeamsCallsState(val);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("metakeet_auto_record_teams", String(val));
    }
  };

  const checkHealth = useCallback(async ({ allowRetry = true } = {}) => {
    try {
      const h = await platformApi.health(12000);
      setHealth(h);
      setBackendStatus(h?.postgresql?.connected ? "connected" : "unreachable");
      return h;
    } catch (firstErr) {
      if (allowRetry) {
        setBackendStatus("waking");
        try {
          // One longer retry handles Render Free cold-start wakeup cleanly
          const h2 = await platformApi.health(25000);
          setHealth(h2);
          setBackendStatus(h2?.postgresql?.connected ? "connected" : "unreachable");
          return h2;
        } catch (retryErr) {
          setHealth({
            status: "unreachable",
            postgresql: { connected: false, error: retryErr.message },
          });
          setBackendStatus("unreachable");
          return null;
        }
      }
      setHealth({
        status: "unreachable",
        postgresql: { connected: false, error: firstErr.message },
      });
      setBackendStatus("unreachable");
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function validateSession() {
      if (!platformApi.token) {
        if (active) {
          setSessionValidating(false);
          setAuthLoading(false);
        }
        return;
      }

      const attemptMe = async (timeoutMs) => {
        const res = await platformApi.me(timeoutMs);
        if (active) {
          setUser(res.user);
          setCompany(res.company);
          platformApi.setCachedSession(res.user, res.company);
        }
      };

      try {
        await attemptMe(12000);
      } catch (err) {
        // Clear token ONLY on real auth failures (401/403), never on transient cold-start timeouts
        if (err?.status === 401 || err?.status === 403) {
          platformApi.setToken(null);
          if (active) {
            setUser(null);
            setCompany(null);
          }
        } else {
          try {
            await attemptMe(25000);
          } catch (retryErr) {
            if (retryErr?.status === 401 || retryErr?.status === 403) {
              platformApi.setToken(null);
              if (active) {
                setUser(null);
                setCompany(null);
              }
            }
          }
        }
      } finally {
        if (active) {
          setSessionValidating(false);
          setAuthLoading(false);
        }
      }
    }

    // Run backend health probe and session validation in parallel (never sequentially)
    const timer = setTimeout(() => {
      if (!active) return;
      Promise.allSettled([checkHealth({ allowRetry: true }), validateSession()]);
    }, 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [checkHealth]);

  // Sync auth session to Electron desktop companion for background trigger polling
  useEffect(() => {
    if (!window.metakeetDesktop?.setAuthSession) return;
    window.metakeetDesktop.setAuthSession({
      apiBaseUrl: getApiBaseUrl(),
      token: user ? platformApi.token || "" : "",
    });
  }, [user]);

  // Listen to Electron global shortcut Ctrl+Shift+Space to jump directly to Universal Voice-to-Text
  useEffect(() => {
    if (!window.metakeetDesktop?.onGlobalDictationTrigger) return undefined;
    return window.metakeetDesktop.onGlobalDictationTrigger(() => {
      setActivePage("Universal Voice-to-Text");
    });
  }, []);

  // Listen to n8n / Desktop Companion upcoming meeting triggers
  useEffect(() => {
    if (!window.metakeetDesktop?.onIncomingMeetingTrigger) return undefined;
    return window.metakeetDesktop.onIncomingMeetingTrigger((trigger) => {
      setPendingMeetingTrigger(trigger);
      setActivePage("Live Meeting Intelligence");
    });
  }, []);

  // Continuous background Teams call join/leave monitoring in Electron Desktop Companion
  useEffect(() => {
    if (!window.metakeetDesktop?.onTeamsMonitorUpdate) return undefined;
    window.metakeetDesktop.getTeamsMonitorState?.().then((snap) => {
      if (snap) {
        setTeamsMonitorState(snap);
        prevInCallRef.current = Boolean(snap.inActiveCall);
      }
    }).catch(() => {});

    return window.metakeetDesktop.onTeamsMonitorUpdate((snap) => {
      setTeamsMonitorState(snap);
      const nowInCall = Boolean(snap?.inActiveCall);
      if (nowInCall && !prevInCallRef.current && user && autoRecordTeamsCalls) {
        setAutoCallEvent({
          detectedAt: Date.now(),
          matchedTitle: snap.matchedTitle || "Microsoft Teams Meeting",
          detectionReason: snap.detectionReason || "",
        });
        setActivePage("Live Meeting Intelligence");
      }
      prevInCallRef.current = nowInCall;
    });
  }, [user, autoRecordTeamsCalls]);

  const signIn = async (credentials) => {
    const res = await platformApi.login(credentials);
    platformApi.setToken(res.token);
    platformApi.setCachedSession(res.user, res.company);
    setUser(res.user);
    setCompany(res.company);
    setBackendStatus("connected");
    return res;
  };

  const registerWorkspace = async (payload) => {
    const res = await platformApi.register(payload);
    platformApi.setToken(res.token);
    platformApi.setCachedSession(res.user, res.company);
    setUser(res.user);
    setCompany(res.company);
    setBackendStatus("connected");
    return res;
  };

  const signOut = () => {
    platformApi.setToken(null);
    setUser(null);
    setCompany(null);
    setActivePage("Dashboard");
  };

  const navigateTo = (page) => {
    setActivePage(page);
    setMobileMenuOpen(false);
  };

  return (
    <PlatformContext.Provider
      value={{
        activePage,
        navigateTo,
        user,
        company,
        setCompany,
        authLoading,
        sessionValidating,
        health,
        backendStatus,
        checkHealth,
        signIn,
        registerWorkspace,
        signOut,
        mobileMenuOpen,
        setMobileMenuOpen,
        pendingMeetingTrigger,
        setPendingMeetingTrigger,
        teamsMonitorState,
        autoRecordTeamsCalls,
        setAutoRecordTeamsCalls,
        autoCallEvent,
        setAutoCallEvent,
      }}
    >
      {children}
    </PlatformContext.Provider>
  );
}
