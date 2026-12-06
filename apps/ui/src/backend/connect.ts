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

/**
 * Waits for the backend's port, which the desktop shell sends once the page has loaded.
 *
 * @param target the window to listen on
 * @param timeoutMs how long to wait before deciding there is no backend (a plain browser)
 * @returns the port, or null when none came
 */
export function waitForBackendPort(target: Window, timeoutMs = 5000): Promise<Port | null> {
  return new Promise(resolve => {
    let timer: ReturnType<typeof setTimeout> | undefined = undefined
    const onMessage = (event: MessageEvent) => {
      const [port] = event.ports
      if (event.source === target && event.data === PORT_MESSAGE && port !== undefined) {
        clearTimeout(timer)
        target.removeEventListener('message', onMessage)
        resolve(fromMessagePort(port))
      }
    }
    timer = setTimeout(() => {
      target.removeEventListener('message', onMessage)
      resolve(null)
    }, timeoutMs)
    target.addEventListener('message', onMessage)
  })
}
