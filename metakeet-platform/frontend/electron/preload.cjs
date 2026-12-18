const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("metakeetDesktop", {
  isElectron: true,
  getDesktopInfo: () => ipcRenderer.invoke("metakeet:get-desktop-info"),
  copyToClipboard: (text) => ipcRenderer.invoke("metakeet:copy-to-clipboard", text),
  notify: (payload) => ipcRenderer.invoke("metakeet:notify", payload),
  launchTeamsMeeting: (payload) => ipcRenderer.invoke("metakeet:launch-teams-meeting", payload),
  openTeamsApp: () => ipcRenderer.invoke("metakeet:open-teams-app"),
  startTeamsMonitor: (payload) => ipcRenderer.invoke("metakeet:start-teams-monitor", payload),
  stopTeamsMonitor: () => ipcRenderer.invoke("metakeet:stop-teams-monitor"),
  getTeamsMonitorState: () => ipcRenderer.invoke("metakeet:get-teams-monitor-state"),
  setAuthSession: (payload) => ipcRenderer.invoke("metakeet:set-auth-session", payload),
  onGlobalDictationTrigger: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("metakeet:global-dictation-trigger", handler);
    return () => ipcRenderer.removeListener("metakeet:global-dictation-trigger", handler);
  },
  onIncomingMeetingTrigger: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("metakeet:incoming-meeting-trigger", handler);
    return () => ipcRenderer.removeListener("metakeet:incoming-meeting-trigger", handler);
  },
  onTeamsMonitorUpdate: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("metakeet:teams-monitor-update", handler);
    return () => ipcRenderer.removeListener("metakeet:teams-monitor-update", handler);
  },
});
