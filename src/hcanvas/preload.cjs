const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hcanvasDesktop', {
  openProject: (projectPath) => ipcRenderer.invoke('hcanvas:open-project', projectPath),
  integrationStatus: () => ipcRenderer.invoke('hcanvas:integration-status'),
  openHadamard: () => ipcRenderer.invoke('hcanvas:integration-open-hadammand'),
  openExternal: (url) => ipcRenderer.invoke('hcanvas:integration-open-external', url),
  chooseProject: () => ipcRenderer.invoke('hcanvas:choose-project'),
  listProjects: () => ipcRenderer.invoke('hcanvas:list-projects'),
  deleteProject: (projectPath, confirmName) => ipcRenderer.invoke('hcanvas:delete-project', { projectPath, confirmName }),
  getDataRoot: () => ipcRenderer.invoke('hcanvas:get-data-root'),
  chooseDataRoot: () => ipcRenderer.invoke('hcanvas:choose-data-root'),
  restartApp: () => ipcRenderer.invoke('hcanvas:restart-app'),
  chooseDirectory: () => ipcRenderer.invoke('hcanvas:choose-directory'),
  chooseRuntimePath: (kind) => ipcRenderer.invoke('hcanvas:choose-runtime-path', kind),
  revealInFolder: (rootId, path) => ipcRenderer.invoke('hcanvas:reveal-in-folder', rootId, path),
  getUpdateState: () => ipcRenderer.invoke('hcanvas:update-state'),
  checkForUpdates: () => ipcRenderer.invoke('hcanvas:check-updates'),
  downloadUpdate: () => ipcRenderer.invoke('hcanvas:download-update'),
  installUpdate: () => ipcRenderer.invoke('hcanvas:install-update'),
  openUpdateRelease: (url) => ipcRenderer.invoke('hcanvas:open-update-release', url),
  onUpdateState: (callback) => { const listener = (_event, state) => callback(state); ipcRenderer.on('hcanvas:update-state', listener); return () => ipcRenderer.removeListener('hcanvas:update-state', listener); },
  platform: process.platform,
});
