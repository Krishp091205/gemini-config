const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kookieAPI', {
  onActivate:      (cb) => ipcRenderer.on('activate',       (_, d) => cb(d)),
  onSetState:      (cb) => ipcRenderer.on('set-state',      (_, s) => cb(s)),
  onPlatformInfo:  (cb) => ipcRenderer.on('platform-info',  (_, d) => cb(d)),
  onToolRegistry:  (cb) => ipcRenderer.on('tool-registry',  (_, d) => cb(d)),
  onScreenSize:    (cb) => ipcRenderer.on('screen-size',    (_, d) => cb(d)),
  onChatClosed:    (cb) => ipcRenderer.on('chat-closed',    (_)    => cb()),
  onModeSwitch:    (cb) => ipcRenderer.on('mode-switch',    (_, m) => cb(m)),

  notifyClicked:   ()      => ipcRenderer.send('kookie-clicked'),
  moveWindow:      (x, y)  => ipcRenderer.send('move-window', { x, y }),
  resizeWindow:    (w, h)  => ipcRenderer.send('resize-window', { width: w, height: h }),
  closeChat:       ()      => ipcRenderer.send('close-chat'),
  switchMode:      (mode)  => ipcRenderer.send('switch-mode', { mode }),

  sendCommand:     (prompt)  => ipcRenderer.invoke('kookie-command', { prompt }),
  openApp:         (appName) => ipcRenderer.invoke('open-app', { app: appName }),
  getSystemInfo:   ()        => ipcRenderer.invoke('get-system-info'),
  getTools:        ()        => ipcRenderer.invoke('get-tools'),
  getPlatform:     ()        => ipcRenderer.invoke('get-platform'),
  getScreen:       ()        => ipcRenderer.invoke('get-screen'),
});
