const {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  clipboard,
  Notification,
} = require("electron");
const path = require("node:path");

let mainWindow = null;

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

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function registerGlobalDictationShortcut() {
  const accelerator = "CommandOrControl+Shift+Space";
  const ok = globalShortcut.register(accelerator, () => {
    if (!mainWindow) {
      createWindow();
    } else {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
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

ipcMain.handle("metakeet:get-desktop-info", () => ({
  isElectron: true,
  platform: process.platform,
  shortcut: "Ctrl+Shift+Space (Cmd+Shift+Space on macOS)",
  systemWidePasteNote:
    "Global shortcut focuses METAKEET AI Universal Voice-to-Text and copies dictated text to the system clipboard for pasting into any app.",
}));

ipcMain.handle("metakeet:notify", (_event, { title, body }) => {
  if (Notification.isSupported()) {
    new Notification({ title: title || "METAKEET AI", body: body || "" }).show();
    return { shown: true };
  }
  return { shown: false };
});

app.whenReady().then(() => {
  createWindow();
  registerGlobalDictationShortcut();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
