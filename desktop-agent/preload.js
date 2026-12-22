const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('agent', {
  do: (name, arg) => ipcRenderer.send('do', name, arg),
  onState: (fn) => ipcRenderer.on('state', (_event, state) => fn(state)),
  onTick: (fn) => ipcRenderer.on('tick', (_event, tick) => fn(tick)),
});
