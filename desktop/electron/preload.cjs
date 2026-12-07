const { contextBridge, ipcRenderer } = require('electron');

// Expose a minimal IPC API to the renderer process
contextBridge.exposeInMainWorld('api', {
  loadData: () => ipcRenderer.invoke('load-data'),
  saveData: (data) => ipcRenderer.invoke('save-data', data),
  chooseDataLocation: () => ipcRenderer.invoke('choose-data-location'),
  chooseDataFolder: () => ipcRenderer.invoke('choose-data-folder'),
  moveDataToFolder: (newFolderPath) => ipcRenderer.invoke('move-data-to-folder', { newFolderPath }),
  openDataFolder: () => ipcRenderer.invoke('open-data-folder'),
  backupNow: () => ipcRenderer.invoke('backup-now'),
  getAppState: () => ipcRenderer.invoke('get-app-state'),
  setAppState: (state) => ipcRenderer.invoke('set-app-state', state),
  getDefaultPath: () => ipcRenderer.invoke('get-default-path'),
  getCurrentDataPath: () => ipcRenderer.invoke('get-current-data-path'),
  checkConflicts: (filePath) => ipcRenderer.invoke('check-conflicts', { filePath }),
  saveImage: (dataUrl, suggestedName) => ipcRenderer.invoke('save-image', { dataUrl, suggestedName }),
  getIconThemes: () => ipcRenderer.invoke('get-icon-themes'),
  setIconTheme: (iconTheme) => ipcRenderer.invoke('set-icon-theme', iconTheme),
  reloadWithIcon: (iconTheme) => ipcRenderer.invoke('reload-with-icon', iconTheme),
  refreshData: () => ipcRenderer.invoke('refresh-data'),
  setWatcherEnabled: (enabled) => ipcRenderer.invoke('set-watcher-enabled', enabled),
  getWatcherEnabled: () => ipcRenderer.invoke('get-watcher-enabled'),
  // v1.2.0: local reminder/nudge toasts while the app runs (offline — the
  // OS notification surface only; the renderer plans via @habit-tracker/core).
  // v1.4.0: an optional clickAction { openFile } makes clicking the toast
  // open that local file instead of just focusing the app.
  showNotification: (title, body, clickAction) => ipcRenderer.invoke('show-notification', { title, body, clickAction }),
  // v1.4.0: pick the file a habit's notification opens when clicked
  chooseNotificationFile: () => ipcRenderer.invoke('choose-notification-file'),
  onExternalChange: (callback) => {
    const listener = (event, payload) => callback({ payload });
    ipcRenderer.on('external-change', listener);
    return () => ipcRenderer.removeListener('external-change', listener);
  }
});
