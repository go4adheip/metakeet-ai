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
const { execFile } = require("node:child_process");
const path = require("node:path");

let mainWindow = null;
let tray = null;
let isQuitting = false;
let companionServer = null;
let monitorTimer = null;
let backendPollTimer = null;
let activeMonitorTarget = null;
let authSession = { apiBaseUrl: "", token: "" };
const seenTriggerIds = new Set();
let lastTeamsState = {
  monitoring: false,
  teamsRunning: false,
  inActiveCall: false,
  windowTitles: [],
  matchedTitle: "",
  checkedAt: null,
};

const DESKTOP_AGENT_PORT = Number(process.env.DESKTOP_AGENT_PORT) || 5714;
const DESKTOP_AGENT_TOKEN = (process.env.DESKTOP_AGENT_TOKEN || "").trim();

const IDLE_TEAMS_TITLES = new Set([
  "microsoft teams",
  "chat | microsoft teams",
  "calendar | microsoft teams",
  "activity | microsoft teams",
  "teams | microsoft teams",
  "calls | microsoft teams",
  "files | microsoft teams",
  "apps | microsoft teams",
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

function isCallWindowTitle(title = "", expectedTitle = "") {
  const norm = String(title || "").trim().toLowerCase();
  if (!norm) return false;
  if (IDLE_TEAMS_TITLES.has(norm)) return false;
  if (expectedTitle) {
    const cleanExpected = expectedTitle.trim().toLowerCase();
    if (cleanExpected && norm.includes(cleanExpected.slice(0, 18))) {
      return true;
    }
  }
  if (/^(meeting|call|in call|teams meeting|presenting)/i.test(norm)) return true;
  // New Teams opens active calls in a separate window titled "<Meeting Subject> | Microsoft Teams"
  if (norm.includes("| microsoft teams") && !IDLE_TEAMS_TITLES.has(norm)) {
    return true;
  }
  return false;
}

function inspectWindowsTeamsState(expectedTitle = "") {
  return new Promise((resolve) => {
    if (process.platform !== "win32") {
      resolve({
        teamsRunning: false,
        inActiveCall: false,
        windowTitles: [],
        matchedTitle: "",
        checkedAt: new Date().toISOString(),
      });
      return;
    }

    const psScript = [
      "$procs = Get-Process -Name 'ms-teams','Teams' -ErrorAction SilentlyContinue |",
      "Where-Object { $_.MainWindowTitle } |",
      "Select-Object -ExpandProperty MainWindowTitle;",
      "if ($null -eq $procs) { '[]' } else { @($procs) | ConvertTo-Json -Compress }",
    ].join(" ");

    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", psScript],
      { timeout: 3500 },
      (err, stdout) => {
        if (err) {
          resolve({
            teamsRunning: false,
            inActiveCall: false,
            windowTitles: [],
            matchedTitle: "",
            error: err.message,
            checkedAt: new Date().toISOString(),
          });
          return;
        }
        let titles = [];
        try {
          const parsed = JSON.parse(String(stdout || "[]").trim() || "[]");
          titles = Array.isArray(parsed) ? parsed : [parsed];
        } catch {
          titles = [];
        }
        const matched = titles.find((t) => isCallWindowTitle(t, expectedTitle)) || "";
        resolve({
          teamsRunning: titles.length > 0,
          inActiveCall: Boolean(matched),
          windowTitles: titles,
          matchedTitle: matched,
          checkedAt: new Date().toISOString(),
        });
      }
    );
  });
}

async function pollTeamsMonitor() {
  const snapshot = await inspectWindowsTeamsState(activeMonitorTarget?.title || "");
  lastTeamsState = {
    monitoring: Boolean(monitorTimer),
    ...snapshot,
  };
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
  monitorTimer = setInterval(pollTeamsMonitor, 4000);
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

function createSystemTray() {
  if (tray) return;
  try {
    const iconPath = path.join(__dirname, "../../teams-app/color.png");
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

function startCompanionHttpServer() {
  if (companionServer) return;

  companionServer = http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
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
          teamsMonitor: lastTeamsState,
          authRequired: Boolean(DESKTOP_AGENT_TOKEN),
        })
      );
      return;
    }

    if (req.url === "/api/teams-status" && req.method === "GET") {
      inspectWindowsTeamsState(activeMonitorTarget?.title || "").then((snap) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ...snap, monitoring: Boolean(monitorTimer) }));
      });
      return;
    }

    if (req.url === "/api/meeting-trigger" && req.method === "POST") {
      if (DESKTOP_AGENT_TOKEN) {
        const hdr = req.headers["x-desktop-token"] || "";
        const bearer = (req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
        const candidate = String(hdr || bearer);
        const a = Buffer.from(candidate);
        const b = Buffer.from(DESKTOP_AGENT_TOKEN);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Unauthorized desktop companion token" }));
          return;
        }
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
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 720,
    title: "METAKEET AI — Enterprise Platform",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });

  const devUrl = process.env.VITE_DEV_URL || "http://127.0.0.1:5174";
  mainWindow.loadURL(devUrl);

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

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("before-quit", () => {
  isQuitting = true;
});

app.on("will-quit", () => {
  stopTeamsMonitor();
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
