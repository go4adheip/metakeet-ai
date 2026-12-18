import { useCallback, useEffect, useState } from "react";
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
      }}
    >
      {children}
    </PlatformContext.Provider>
  );
}
