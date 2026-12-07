// The preload script hands the backend's ports (the contract's and the frame path's) to the page. A port can't cross the
// context bridge, so they are passed on with window.postMessage, which can transfer them. Besides them the page has the
// Window menu, to say what it shows and hear what is chosen, the app's updates, the choice of a Bluetooth device, and the
// system's keeper of secrets. Nothing else of Electron or Node reaches it.
import { contextBridge, ipcRenderer } from 'electron'
import {
  CHOSEN_MESSAGE, DEVICES_MESSAGE, DEVICE_MESSAGE, MENU_MESSAGE, PORT_MESSAGE, SECRET_MESSAGE, UPDATE_ASK_MESSAGE, UPDATE_MESSAGE,
} from './channel'

// The preload runs in the renderer; the node environment has no DOM types, so the one call it makes is declared here.
declare const window: { postMessage(message: unknown, targetOrigin: string, transfer?: unknown[]): void }

ipcRenderer.on(PORT_MESSAGE, event => {
  window.postMessage(PORT_MESSAGE, '*', event.ports)
})

contextBridge.exposeInMainWorld('flightDeckMenu', {
  show: (menu: unknown) => ipcRenderer.send(MENU_MESSAGE, menu),
  onChosen: (listener: (id: string) => void) => {
    ipcRenderer.on(CHOSEN_MESSAGE, (_, id: string) => listener(id))
  },
})

contextBridge.exposeInMainWorld('flightDeckSecrets', {
  seal: (text: string) => ipcRenderer.invoke(SECRET_MESSAGE, { what: 'seal', text }),
  open: (text: string) => ipcRenderer.invoke(SECRET_MESSAGE, { what: 'open', text }),
})

contextBridge.exposeInMainWorld('flightDeckBluetooth', {
  choose: (id: string) => ipcRenderer.send(DEVICE_MESSAGE, id),
  onDevices: (listener: (devices: unknown) => void) => {
    ipcRenderer.on(DEVICES_MESSAGE, (_, devices: unknown) => listener(devices))
  },
})

contextBridge.exposeInMainWorld('flightDeckUpdates', {
  ask: (what: unknown) => ipcRenderer.send(UPDATE_ASK_MESSAGE, what),
  onState: (listener: (state: unknown) => void) => {
    ipcRenderer.on(UPDATE_MESSAGE, (_, state: unknown) => listener(state))
  },
})
