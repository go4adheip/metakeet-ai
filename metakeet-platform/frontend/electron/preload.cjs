const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("metakeetDesktop", {
  isElectron: true,
  getDesktopInfo: () => ipcRenderer.invoke("metakeet:get-desktop-info"),
  copyToClipboard: (text) => ipcRenderer.invoke("metakeet:copy-to-clipboard", text),
  notify: (payload) => ipcRenderer.invoke("metakeet:notify", payload),
  onGlobalDictationTrigger: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on("metakeet:global-dictation-trigger", handler);
    return () => ipcRenderer.removeListener("metakeet:global-dictation-trigger", handler);
  },
});
