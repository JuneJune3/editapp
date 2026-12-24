const { contextBridge, ipcRenderer, webUtils } = require('electron')
const call = n => async (...a) => { try { return await ipcRenderer.invoke(n, ...a) } catch (e) { throw new Error(String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')) } }
const names = ['size', 'read', 'pickMedia', 'relink', 'openProject', 'saveProject', 'saveFile', 'openText', 'writer', 'write', 'close', 'reveal', 'getData', 'setData', 'link', 'signin', 'win', 'reallyClose', 'update', 'clipReady', 'clipSetup', 'clipFetch', 'clipCancel', 'clipShow']
contextBridge.exposeInMainWorld('desktop', {
  ...Object.fromEntries(names.map(n => [n, call(n)])),
  version: process.argv.find(a => a.startsWith('--appv='))?.slice(7) ?? '',
  pathFor: async f => { const p = webUtils.getPathForFile(f); if (p) await ipcRenderer.invoke('allow', p); return p },
  onClose: f => { ipcRenderer.on('ask-close', () => f()) },
  onOpen: f => { ipcRenderer.on('open', (_e, p) => f(p)); void ipcRenderer.invoke('ready') },
  onClip: f => { const h = (_e, m) => f(m); ipcRenderer.on('clip-progress', h); return () => ipcRenderer.off('clip-progress', h) },
  onAuth: f => { ipcRenderer.on('auth', (_e, u) => f(u)) },
})
