import { contextBridge, ipcRenderer } from 'electron'
import type { Notice } from '../shared'
contextBridge.exposeInMainWorld('studio', {
  async call(method: string, payload: unknown) {
    const result = await ipcRenderer.invoke('studio', method, payload)
    if (!result.ok) throw Error(result.message)
    return result.value
  },
  on(callback: (event: Notice) => void) {
    const handler = (_: unknown, event: Notice) => callback(event)
    ipcRenderer.on('update', handler)
    return () => ipcRenderer.removeListener('update', handler)
  },
})
