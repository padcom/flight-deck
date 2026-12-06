import type { Port } from '@flight-deck/ipc'

/** The message the desktop shell's preload script sends with the backend's port. */
export const PORT_MESSAGE = 'flight-deck:backend-port'

/**
 * Adapts a DOM MessagePort to the IPC package's Port.
 *
 * @param port the browser's port
 * @returns the same port as a Port
 */
export function fromMessagePort(port: MessagePort): Port {
  return {
    postMessage: message => port.postMessage(message),
    listen(listener) {
      const onMessage = (event: MessageEvent) => listener(event.data)
      port.addEventListener('message', onMessage)
      port.start()

      return () => port.removeEventListener('message', onMessage)
    },
  }
}

/** The backend's ports: the contract's, and the frame path's (docs/ELECTRON-UI.md, "Telemetry: two paths"). */
export interface BackendPorts {
  /** Requests and events. */
  port: Port
  /** The frames, or null when the shell sent none. */
  frames: Port | null
}

/**
 * Adapts a port the shell may not have sent.
 *
 * @param port the browser's port, if any
 * @returns the same port as a Port, or null
 */
function optionalPort(port: MessagePort | undefined): Port | null {
  return port === undefined ? null : fromMessagePort(port)
}

/**
 * Waits for the backend's ports, which the desktop shell sends once the page has loaded.
 *
 * @param target the window to listen on
 * @param timeoutMs how long to wait before deciding there is no backend (a plain browser)
 * @returns the ports, or null when none came
 */
export function waitForBackendPorts(target: Window, timeoutMs = 5000): Promise<BackendPorts | null> {
  return new Promise(resolve => {
    let timer: ReturnType<typeof setTimeout> | undefined = undefined
    const onMessage = (event: MessageEvent) => {
      const [port, frames] = event.ports
      if (event.source === target && event.data === PORT_MESSAGE && port !== undefined) {
        clearTimeout(timer)
        target.removeEventListener('message', onMessage)
        resolve({ port: fromMessagePort(port), frames: optionalPort(frames) })
      }
    }
    timer = setTimeout(() => {
      target.removeEventListener('message', onMessage)
      resolve(null)
    }, timeoutMs)
    target.addEventListener('message', onMessage)
  })
}

/**
 * Waits for the backend's contract port, which the desktop shell sends once the page has loaded.
 *
 * @param target the window to listen on
 * @param timeoutMs how long to wait before deciding there is no backend (a plain browser)
 * @returns the port, or null when none came
 */
export async function waitForBackendPort(target: Window, timeoutMs = 5000): Promise<Port | null> {
  return (await waitForBackendPorts(target, timeoutMs))?.port ?? null
}
