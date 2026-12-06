// The preload script hands the backend's ports (the contract's and the frame path's) to the page. A port can't cross the
// context bridge, so they are passed on with window.postMessage, which can transfer them. Nothing else of Electron or Node
// reaches the page.
import { ipcRenderer } from 'electron'
import { PORT_MESSAGE } from './channel'

// The preload runs in the renderer; the node environment has no DOM types, so the one call it makes is declared here.
declare const window: { postMessage(message: unknown, targetOrigin: string, transfer?: unknown[]): void }

ipcRenderer.on(PORT_MESSAGE, event => {
  window.postMessage(PORT_MESSAGE, '*', event.ports)
})
