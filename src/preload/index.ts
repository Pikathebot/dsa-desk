import { contextBridge, ipcRenderer } from 'electron'

const channels = ['data-changed', 'navigate', 'update', 'ai-text']

contextBridge.exposeInMainWorld('desk', {
  call: (name: string, args: unknown[]) => ipcRenderer.invoke('api', name, args),
  on: (channel: string, cb: (...args: unknown[]) => void) => {
    if (!channels.includes(channel)) throw new Error(`Unknown channel: ${channel}`)
    const listener = (_e: unknown, ...args: unknown[]) => cb(...args)
    ipcRenderer.on(channel, listener)
    return () => void ipcRenderer.removeListener(channel, listener)
  }
})
