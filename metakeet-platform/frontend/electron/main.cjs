const {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  clipboard,
  Notification,
  session,
  desktopCapturer,
  shell,
  Tray,
  Menu,
  nativeImage,
} = require("electron");
const http = require("node:http");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const { spawn } = require("node:child_process");
const path = require("node:path");

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let mainWindow = null;
let tray = null;
let isQuitting = false;
let companionServer = null;
let monitorTimer = null;
let backendPollTimer = null;
let activeMonitorTarget = null;
let teamsProbeProc = null;
let probeQueue = Promise.resolve();
let authSession = { apiBaseUrl: "", token: "" };
const seenTriggerIds = new Set();
let lastTeamsState = {
  monitoring: false,
  teamsRunning: false,
  teamsMicActive: false,
  inActiveCall: false,
  detectionReason: "",
  windowTitles: [],
  matchedTitle: "",
  checkedAt: null,
};

const DESKTOP_AGENT_PORT = Number(process.env.DESKTOP_AGENT_PORT) || 5714;
let desktopAgentToken = (process.env.DESKTOP_AGENT_TOKEN || "").trim();
let desktopAgentTokenSource = desktopAgentToken ? "env" : "pending";

function resolveDesktopAgentToken() {
  if (desktopAgentToken) return desktopAgentToken;
  const userDataDir = app.getPath("userData");
  fs.mkdirSync(userDataDir, { recursive: true });
  const tokenFile = path.join(userDataDir, "desktop-agent.token");
  try {
    if (fs.existsSync(tokenFile)) {
      const existing = fs.readFileSync(tokenFile, "utf8").trim();
      if (existing.length >= 32) {
        desktopAgentToken = existing;
        desktopAgentTokenSource = "generated";
        return desktopAgentToken;
      }
    }
  } catch {
    // Fall through to regenerate
  }
  const generated = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(tokenFile, generated, { encoding: "utf8", mode: 0o600 });
  desktopAgentToken = generated;
  desktopAgentTokenSource = "generated";
  return desktopAgentToken;
}

function isAuthorizedDesktopRequest(req, expectedToken) {
  if (!expectedToken) return false;
  const hdr = req.headers["x-desktop-token"] || "";
  const bearer = String(req.headers.authorization || "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  const candidate = String(hdr || bearer).trim();
  const a = Buffer.from(candidate);
  const b = Buffer.from(expectedToken);
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

const IDLE_TEAMS_TITLES = new Set([
  "microsoft teams",
  "microsoft teams (work or school)",
  "meet | microsoft teams",
  "meet now | microsoft teams",
  "home | microsoft teams",
  "communities | microsoft teams",
  "chat | microsoft teams",
  "calendar | microsoft teams",
  "activity | microsoft teams",
  "teams | microsoft teams",
  "calls | microsoft teams",
  "files | microsoft teams",
  "apps | microsoft teams",
  "people | microsoft teams",
  "notifications | microsoft teams",
  "settings | microsoft teams",
  "join a meeting | microsoft teams",
  "join conversation | microsoft teams",
]);

function convertToTeamsDesktopUri(joinUrl = "") {
  const clean = String(joinUrl || "").trim();
  if (!clean) return "msteams:";
  if (/^(msteams|ms-teams):/i.test(clean)) return clean;
  if (/^https:\/\/teams\.(microsoft|live)\.com\//i.test(clean)) {
    return clean.replace(/^https:\/\/teams\.(microsoft|live)\.com/i, "msteams:");
  }
  return clean;
}

function isIdleTeamsTitle(title = "") {
  const norm = String(title || "").trim().toLowerCase();
  if (!norm) return true;
  if (IDLE_TEAMS_TITLES.has(norm)) return true;
  if (/^(meet|meet now|home|communities|chat|calendar|activity|teams|calls|files|apps|people|notifications|settings|search|join a meeting|join conversation)\s*\|/i.test(norm)) {
    return true;
  }
  return false;
}

function isCallWindowTitle(title = "", expectedTitle = "", allTitles = [], renderActive = false) {
  const norm = String(title || "").trim().toLowerCase();
  if (!norm) return false;
  if (isIdleTeamsTitle(norm)) return false;
  if (norm.includes("meeting compact view")) return true;
  if (/^(in call|call in progress|call with)/i.test(norm)) return true;
  if (expectedTitle && allTitles.length >= 2 && renderActive) {
    const cleanExpected = expectedTitle.trim().toLowerCase();
    if (cleanExpected && norm.includes(cleanExpected.slice(0, 18))) {
      return true;
    }
  }
  return false;
}

const WIN32_PROBE_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Diagnostics;

public class TeamsAudioProbe {
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}
    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator {
        int NotImpl1();
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
    }
    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice {
        int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    }
    [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionManager2 {
        int NotImpl1(); int NotImpl2();
        int GetSessionEnumerator(out IAudioSessionEnumerator SessionEnum);
    }
    [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionEnumerator {
        int GetCount(out int SessionCount);
        int GetSession(int SessionCount, out IAudioSessionControl Session);
    }
    [Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl {
        int GetState(out int pRetVal);
    }
    [Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl2 : IAudioSessionControl {
        new int GetState(out int pRetVal);
        int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
        int SetDisplayName(string Value, Guid EventContext);
        int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
        int SetIconPath(string Value, Guid EventContext);
        int GetGroupingParam(out Guid pRetVal);
        int SetGroupingParam(Guid Override, Guid EventContext);
        int NotImpl1(); int NotImpl2();
        int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
        int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
        int GetProcessId(out uint pRetVal);
        int IsSystemSoundsSession();
        int SetDuckingPreference(bool optOut);
    }
    public static bool IsTeamsSessionActive(int dataFlow) {
        try {
            var enumObj = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
            for (int role = 0; role <= 2; role += 2) {
                IMMDevice dev;
                if (enumObj.GetDefaultAudioEndpoint(dataFlow, role, out dev) != 0 || dev == null) continue;
                Guid iid = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
                object mgrObj;
                if (dev.Activate(ref iid, 23, IntPtr.Zero, out mgrObj) != 0) continue;
                var mgr = (IAudioSessionManager2)mgrObj;
                IAudioSessionEnumerator sessions;
                mgr.GetSessionEnumerator(out sessions);
                int count; sessions.GetCount(out count);
                for (int i = 0; i < count; i++) {
                    IAudioSessionControl ctrl;
                    sessions.GetSession(i, out ctrl);
                    int st = 0; ctrl.GetState(out st);
                    if (st != 1) continue;
                    var c2 = ctrl as IAudioSessionControl2;
                    if (c2 == null) continue;
                    uint pid = 0; c2.GetProcessId(out pid);
                    if (pid == 0) continue;
                    try {
                        string pname = Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant();
                        if (pname == "ms-teams" || pname == "teams") return true;
                    } catch {}
                }
            }
        } catch {}
        return false;
    }
}
"@
while ($null -ne ($line = [Console]::In.ReadLine())) {
    if ($line -eq "QUIT") { break }
    $teamsProcs = @(Get-Process -Name 'ms-teams','Teams' -ErrorAction SilentlyContinue)
    $titles = @($teamsProcs | Where-Object { $_.MainWindowTitle } | Select-Object -ExpandProperty MainWindowTitle)
    $captureActive = [TeamsAudioProbe]::IsTeamsSessionActive(1)
    $renderActive = [TeamsAudioProbe]::IsTeamsSessionActive(0)
    $micRegActive = $false
    $micRoot = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone'
    if (Test-Path $micRoot) {
        $items = Get-ChildItem -Path $micRoot -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.PSChildName -match 'MSTeams|ms-teams|Teams' }
        foreach ($it in $items) {
            $p = Get-ItemProperty $it.PSPath -ErrorAction SilentlyContinue
            if ($p -and $p.LastUsedTimeStart -gt 0 -and $p.LastUsedTimeStop -eq 0) { $micRegActive = $true; break }
        }
    }
    $out = @{ teamsRunning = ($teamsProcs.Count -gt 0); captureActive = $captureActive; renderActive = $renderActive; micRegActive = $micRegActive; titles = $titles } | ConvertTo-Json -Compress
    [Console]::Out.WriteLine($out)
    [Console]::Out.Flush()
}
`;

function ensureProbeProcess() {
  if (teamsProbeProc && !teamsProbeProc.killed) return teamsProbeProc;
  const probeDir = app.getPath("userData") || os.tmpdir();
  fs.mkdirSync(probeDir, { recursive: true });
  const probeScriptPath = path.join(probeDir, "metakeet-teams-audio-probe.ps1");
  fs.writeFileSync(probeScriptPath, WIN32_PROBE_SCRIPT, { encoding: "utf8", mode: 0o600 });
  teamsProbeProc = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", probeScriptPath],
    { stdio: ["pipe", "pipe", "ignore"] }
  );
  teamsProbeProc.on("exit", () => {
    teamsProbeProc = null;
  });
  return teamsProbeProc;
}

function queryWin32TeamsProbe() {
  const run = () =>
    new Promise((resolve) => {
      const proc = ensureProbeProcess();
      let buf = "";
      const timer = setTimeout(() => {
        proc.stdout.off("data", onData);
        resolve(null);
      }, 4000);
      const onData = (chunk) => {
        buf += chunk.toString("utf8");
        const nl = buf.indexOf("\n");
        if (nl !== -1) {
          clearTimeout(timer);
          proc.stdout.off("data", onData);
          const line = buf.slice(0, nl).trim();
          try {
            resolve(JSON.parse(line));
          } catch {
            resolve(null);
          }
        }
      };
      proc.stdout.on("data", onData);
      proc.stdin.write("CHECK\n");
    });

  probeQueue = probeQueue.then(run, run);
  return probeQueue;
}

async function inspectWindowsTeamsState(expectedTitle = "") {
  if (process.platform !== "win32") {
    return {
      teamsRunning: false,
      teamsMicActive: false,
      inActiveCall: false,
      detectionReason: "",
      windowTitles: [],
      matchedTitle: "",
      checkedAt: new Date().toISOString(),
    };
  }

  const parsed = (await queryWin32TeamsProbe()) || {
    teamsRunning: false,
    captureActive: false,
    renderActive: false,
    micRegActive: false,
    titles: [],
  };
  const titles = Array.isArray(parsed.titles)
    ? parsed.titles.filter(Boolean)
    : parsed.titles
    ? [parsed.titles]
    : [];

  const teamsCaptureActive = Boolean(parsed.captureActive || parsed.micRegActive);
  const explicitCallWindow =
    titles.find((t) =>
      isCallWindowTitle(t, expectedTitle, titles, Boolean(parsed.renderActive))
    ) || "";

  // Only detect an active call when Teams has an active Windows audio capture session
  // (or an explicit popped-out call stage window), never from home/chat/preview screens.
  const inActiveCall = Boolean(
    parsed.teamsRunning && (teamsCaptureActive || explicitCallWindow)
  );
  const detectionReason = !inActiveCall
    ? ""
    : teamsCaptureActive
    ? "Microsoft Teams live audio capture session active"
    : "Popped-out Microsoft Teams call window detected";

  return {
    teamsRunning: Boolean(parsed.teamsRunning || titles.length > 0),
    teamsMicActive: teamsCaptureActive,
    renderActive: Boolean(parsed.renderActive),
    inActiveCall,
    detectionReason,
    windowTitles: titles,
    matchedTitle:
      explicitCallWindow ||
      (teamsCaptureActive ? "Microsoft Teams Active Meeting" : ""),
    checkedAt: new Date().toISOString(),
  };
}

async function pollTeamsMonitor() {
  const prevInCall = Boolean(lastTeamsState.inActiveCall);
  const snapshot = await inspectWindowsTeamsState(activeMonitorTarget?.title || "");
  lastTeamsState = {
    monitoring: Boolean(monitorTimer),
    ...snapshot,
  };
  if (!prevInCall && snapshot.inActiveCall) {
    focusMainWindow();
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("metakeet:teams-monitor-update", lastTeamsState);
  }
  return lastTeamsState;
}

function startTeamsMonitor(target = {}) {
  activeMonitorTarget = {
    title: target.title || "",
    graphEventId: target.graphEventId || "",
    startedAt: new Date().toISOString(),
  };
  if (monitorTimer) clearInterval(monitorTimer);
  pollTeamsMonitor();
  monitorTimer = setInterval(pollTeamsMonitor, 3000);
  return { monitoring: true, target: activeMonitorTarget };
}

function stopTeamsMonitor() {
  if (monitorTimer) {
    clearInterval(monitorTimer);
    monitorTimer = null;
  }
  activeMonitorTarget = null;
  lastTeamsState = { ...lastTeamsState, monitoring: false };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("metakeet:teams-monitor-update", lastTeamsState);
  }
  return { monitoring: false };
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
  } else {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
}

function dispatchIncomingTrigger(trigger) {
  if (!trigger) return;
  const dedupeKey = trigger.id || trigger.graphEventId;
  if (dedupeKey) seenTriggerIds.add(String(dedupeKey));
  focusMainWindow();
  if (Notification.isSupported()) {
    new Notification({
      title: "Upcoming Teams Meeting Ready",
      body: `${trigger.title} — Authorize in METAKEET AI to open Teams & capture participant audio.`,
    }).show();
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("metakeet:incoming-meeting-trigger", trigger);
  }
}

async function pollBackendPendingTriggers() {
  if (!authSession.apiBaseUrl || !authSession.token) return;
  const cleanBase = authSession.apiBaseUrl.replace(/\/+$/, "");
  try {
    const res = await fetch(`${cleanBase}/automation/triggers/pending`, {
      headers: { Authorization: `Bearer ${authSession.token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return;
    const data = await res.json().catch(() => ({}));
    const pending = (data.triggers || []).find(
      (t) => (t.status === "pending" || t.status === "prompted") && !seenTriggerIds.has(String(t.id))
    );
    if (pending) {
      dispatchIncomingTrigger(pending);
    }
  } catch {
    // Ignore transient network errors while polling in background
  }
}

function startBackendTriggerPoller() {
  if (backendPollTimer) return;
  backendPollTimer = setInterval(pollBackendPendingTriggers, 15000);
}

function resolveAppIconPath() {
  const brandIcon = path.join(__dirname, "../public/icon-256.png");
  if (fs.existsSync(brandIcon)) return brandIcon;
  return path.join(__dirname, "../../teams-app/color.png");
}

function createSystemTray() {
  if (tray) return;
  try {
    const iconPath = resolveAppIconPath();
    const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
    tray = new Tray(icon);
    tray.setToolTip("METAKEET AI — Desktop Companion (Background Active)");
    const menu = Menu.buildFromTemplate([
      { label: "Open METAKEET AI", click: () => focusMainWindow() },
      { label: "Open Microsoft Teams", click: () => shell.openExternal("msteams:") },
      { type: "separator" },
      {
        label: "Quit Companion",
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(menu);
    tray.on("double-click", () => focusMainWindow());
  } catch (err) {
    console.warn("System tray initialization skipped:", err.message);
  }
}

const ALLOWED_WEB_ORIGINS = new Set([
  "https://metakeet-ai-web.vercel.app",
  "http://127.0.0.1:5174",
  "http://localhost:5174",
]);

function isTrustedAppUrl(rawUrl = "") {
  try {
    const parsed = new URL(String(rawUrl || ""));
    return ALLOWED_WEB_ORIGINS.has(parsed.origin);
  } catch {
    return false;
  }
}

function startCompanionHttpServer() {
  if (companionServer) return;
  const activeToken = resolveDesktopAgentToken();

  companionServer = http.createServer((req, res) => {
    const reqOrigin = String(req.headers.origin || "");
    if (ALLOWED_WEB_ORIGINS.has(reqOrigin)) {
      res.setHeader("Access-Control-Allow-Origin", reqOrigin);
      res.setHeader("Vary", "Origin");
    }
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,X-Desktop-Token");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.url === "/health" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          status: "ok",
          service: "metakeet-desktop-companion",
          platform: process.platform,
          port: DESKTOP_AGENT_PORT,
          authRequired: true,
          tokenSource: desktopAgentTokenSource,
        })
      );
      return;
    }

    if (req.url === "/api/teams-status" && req.method === "GET") {
      if (!isAuthorizedDesktopRequest(req, activeToken)) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Unauthorized desktop companion token" }));
        return;
      }
      inspectWindowsTeamsState(activeMonitorTarget?.title || "").then((snap) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ...snap, monitoring: Boolean(monitorTimer) }));
      });
      return;
    }

    if (req.url === "/api/meeting-trigger" && req.method === "POST") {
      if (!isAuthorizedDesktopRequest(req, activeToken)) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Unauthorized desktop companion token" }));
        return;
      }

      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
        if (body.length > 1024 * 64) req.destroy();
      });
      req.on("end", () => {
        let payload = {};
        try {
          payload = JSON.parse(body || "{}");
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Invalid JSON payload" }));
          return;
        }

        const trigger = {
          id: payload.id || `local_${Date.now()}`,
          graphEventId: payload.graphEventId || "",
          title: payload.title || "Scheduled Microsoft Teams Meeting",
          joinUrl: payload.joinUrl || "",
          startTime: payload.startTime || new Date().toISOString(),
          endTime: payload.endTime || null,
          source: payload.source || "n8n",
          receivedAt: new Date().toISOString(),
        };

        dispatchIncomingTrigger(trigger);

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ accepted: true, awaitingUserAuthorization: true, trigger }));
      });
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  companionServer.on("error", (err) => {
    console.warn("Desktop companion HTTP server error:", err.message);
  });

  companionServer.listen(DESKTOP_AGENT_PORT, "127.0.0.1", () => {
    console.log(`METAKEET Desktop Companion listening on http://127.0.0.1:${DESKTOP_AGENT_PORT}`);
  });
}

function createWindow() {
  const iconPath = resolveAppIconPath();
  const windowIcon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined;
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 720,
    title: "METAKEET AI — Enterprise Platform",
    ...(windowIcon && !windowIcon.isEmpty() ? { icon: windowIcon } : {}),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });

  const targetUrl =
    process.env.METAKEET_APP_URL ||
    process.env.VITE_DEV_URL ||
    "https://metakeet-ai-web.vercel.app";
  mainWindow.loadURL(targetUrl);

  mainWindow.on("close", (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function registerGlobalDictationShortcut() {
  const accelerator = "CommandOrControl+Shift+Space";
  const ok = globalShortcut.register(accelerator, () => {
    focusMainWindow();
    mainWindow?.webContents.send("metakeet:global-dictation-trigger", {
      shortcut: accelerator,
      timestamp: new Date().toISOString(),
    });
  });

  if (!ok) {
    console.warn(`Global shortcut ${accelerator} could not be registered.`);
  }
}

ipcMain.handle("metakeet:copy-to-clipboard", (_event, text) => {
  if (typeof text === "string" && text.length > 0) {
    clipboard.writeText(text);
    return { copied: true };
  }
  return { copied: false };
});

ipcMain.handle("metakeet:get-desktop-info", async () => {
  const teamsState = await inspectWindowsTeamsState(activeMonitorTarget?.title || "");
  return {
    isElectron: true,
    platform: process.platform,
    companionPort: DESKTOP_AGENT_PORT,
    supportsWasapiLoopback: process.platform === "win32",
    shortcut: "Ctrl+Shift+Space (Cmd+Shift+Space on macOS)",
    teamsState,
    systemWidePasteNote:
      "Global shortcut focuses METAKEET AI Universal Voice-to-Text and copies dictated text to the system clipboard for pasting into any app.",
  };
});

ipcMain.handle("metakeet:notify", (_event, { title, body }) => {
  if (Notification.isSupported()) {
    new Notification({ title: title || "METAKEET AI", body: body || "" }).show();
    return { shown: true };
  }
  return { shown: false };
});

ipcMain.handle("metakeet:launch-teams-meeting", async (_event, { joinUrl, title } = {}) => {
  const uri = convertToTeamsDesktopUri(joinUrl);
  try {
    await shell.openExternal(uri);
    const monitor = startTeamsMonitor({ title: title || "" });
    return { launched: true, uri, monitor };
  } catch (err) {
    if (joinUrl && uri !== joinUrl) {
      await shell.openExternal(joinUrl);
      const monitor = startTeamsMonitor({ title: title || "" });
      return { launched: true, uri: joinUrl, fallback: true, monitor };
    }
    return { launched: false, error: err.message };
  }
});

ipcMain.handle("metakeet:open-teams-app", async () => {
  try {
    await shell.openExternal("msteams:");
    return { launched: true, uri: "msteams:" };
  } catch (err) {
    return { launched: false, error: err.message };
  }
});

ipcMain.handle("metakeet:start-teams-monitor", (_event, payload = {}) =>
  startTeamsMonitor(payload)
);

ipcMain.handle("metakeet:stop-teams-monitor", () => stopTeamsMonitor());

ipcMain.handle("metakeet:get-teams-monitor-state", () => pollTeamsMonitor());

ipcMain.handle("metakeet:set-auth-session", (_event, payload = {}) => {
  authSession = {
    apiBaseUrl: String(payload.apiBaseUrl || "").trim(),
    token: String(payload.token || "").trim(),
  };
  if (authSession.token && authSession.apiBaseUrl) {
    pollBackendPendingTriggers();
  }
  return { synced: Boolean(authSession.token) };
});

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents?.getURL?.() || "";
    const trustedOrigin = isTrustedAppUrl(url);
    const allowed = new Set(["media", "display-capture", "audioCapture", "notifications", "clipboard-read", "clipboard-sanitized-write"]);
    callback(Boolean(trustedOrigin && allowed.has(permission)));
  });

  // Enable Windows WASAPI system audio loopback so getDisplayMedia captures all Teams participants
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer
      .getSources({ types: ["screen"] })
      .then((sources) => {
        if (sources && sources[0]) {
          callback({ video: sources[0], audio: "loopback" });
        } else {
          callback({});
        }
      })
      .catch(() => callback({}));
  });

  createWindow();
  createSystemTray();
  registerGlobalDictationShortcut();
  startCompanionHttpServer();
  startBackendTriggerPoller();

  // Defer PowerShell Core Audio probe compilation until after first paint so
  // Electron shows the workspace window immediately without CPU contention.
  let monitorStarted = false;
  const startMonitorOnce = () => {
    if (monitorStarted) return;
    monitorStarted = true;
    startTeamsMonitor();
  };
  if (mainWindow) {
    mainWindow.webContents.once("did-finish-load", () => {
      setTimeout(startMonitorOnce, 300);
    });
  }
  setTimeout(startMonitorOnce, 2000);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("before-quit", () => {
  isQuitting = true;
});

app.on("second-instance", () => {
  focusMainWindow();
});

app.on("will-quit", () => {
  stopTeamsMonitor();
  if (teamsProbeProc && !teamsProbeProc.killed) {
    try {
      teamsProbeProc.stdin.write("QUIT\n");
      teamsProbeProc.kill();
    } catch {
      // ignore probe cleanup
    }
    teamsProbeProc = null;
  }
  if (backendPollTimer) {
    clearInterval(backendPollTimer);
    backendPollTimer = null;
  }
  if (companionServer) {
    companionServer.close();
    companionServer = null;
  }
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin" && !tray) {
    app.quit();
  }
});
