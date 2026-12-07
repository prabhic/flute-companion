const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('echoDesktop', {
  integratedTitleBar: process.platform === 'darwin',
  talk: (request) => ipcRenderer.invoke('echo:talk', request),
  cancel: () => ipcRenderer.invoke('echo:cancel'),
  proposeMusicalEdits: (id, request) => ipcRenderer.invoke('echo:proposeMusicalEdits', id, request),
  cancelMusicalEdits: (id) => ipcRenderer.invoke('echo:cancelMusicalEdits', id),
  reflect: (id, context) => ipcRenderer.invoke('echo:reflect', id, context),
  cancelReflection: (id) => ipcRenderer.invoke('echo:cancelReflection', id),
  speak: (text) => ipcRenderer.invoke('echo:speak', text),
  stopSpeech: () => ipcRenderer.invoke('echo:stopSpeech'),
  saveProposal: (text) => ipcRenderer.invoke('echo:saveProposal', text),
});
