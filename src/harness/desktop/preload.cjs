const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('harnessDesktop', {
  pickWorkspace: () => ipcRenderer.invoke('harness:pick-workspace'),
});
