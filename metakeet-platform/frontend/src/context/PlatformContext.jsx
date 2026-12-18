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
  const [user, setUser] = useState(null);
  const [company, setCompany] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [health, setHealth] = useState({ status: "checking", postgresql: null });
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

  const checkHealth = useCallback(async () => {
    try {
      const h = await platformApi.health();
      setHealth(h);
    } catch (err) {
      setHealth({
        status: "unreachable",
        postgresql: { connected: false, error: err.message },
      });
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      await checkHealth();
      if (platformApi.token) {
        try {
          const res = await platformApi.me();
          if (active) {
            setUser(res.user);
            setCompany(res.company);
          }
        } catch {
          platformApi.setToken(null);
        }
      }
      if (active) setAuthLoading(false);
    }
    bootstrap();
    return () => {
      active = false;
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
    setUser(res.user);
    setCompany(res.company);
    return res;
  };

  const registerWorkspace = async (payload) => {
    const res = await platformApi.register(payload);
    platformApi.setToken(res.token);
    setUser(res.user);
    setCompany(res.company);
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
        health,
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
