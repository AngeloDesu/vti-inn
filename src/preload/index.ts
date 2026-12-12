import { contextBridge, ipcRenderer } from 'electron'

// The renderer gets exactly one capability: calling the main-process handlers registered in src/main/ipc.ts.
contextBridge.exposeInMainWorld('api', {
  invoke: (channel: string, ...args: unknown[]): Promise<unknown> =>
    ipcRenderer.invoke(channel, ...args)
})
