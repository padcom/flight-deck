// The entry point in Electron's utility process. The main process sends one message carrying the ports to the UI: the
// contract's, and the frame path's (docs/ELECTRON-UI.md, "Telemetry: two paths"); from then on the backend talks only to the
// UI, over those ports.
import type { Port } from '@flight-deck/ipc'
import { startBackend } from './backend'

/** The part of Electron's MessagePortMain the backend uses. */
interface MessagePortMain {
  on(event: 'message', listener: (event: { data: unknown }) => void): void
  off(event: 'message', listener: (event: { data: unknown }) => void): void
  postMessage(message: unknown): void
  start(): void
}

/** The part of Electron's `process.parentPort` the backend uses. */
interface ParentPort {
  once(event: 'message', listener: (event: { data: unknown, ports: MessagePortMain[] }) => void): void
}

/**
 * Adapts Electron's MessagePortMain to the IPC package's Port.
 *
 * @param port Electron's port
 * @returns the same port as a Port
 */
function fromMessagePortMain(port: MessagePortMain): Port {
  return {
    postMessage: message => port.postMessage(message),
    listen(listener) {
      const onMessage = (event: { data: unknown }) => listener(event.data)
      port.on('message', onMessage)

      return () => port.off('message', onMessage)
    },
  }
}

/**
 * The frame path's port, started (the backend only sends on it), when the main process sent one.
 *
 * @param port Electron's port, if any
 * @returns the same port as a Port
 */
function started(port: MessagePortMain | undefined): Port | undefined {
  if (port === undefined) {
    return undefined
  }
  port.start()

  return fromMessagePortMain(port)
}

const { parentPort } = process as unknown as { parentPort?: ParentPort }
if (parentPort === undefined) {
  throw new Error('The backend runs in an Electron utility process')
}

parentPort.once('message', ({ ports }) => {
  const [port, frames] = ports
  if (port === undefined) {
    throw new Error('The main process sent no port')
  }
  startBackend(fromMessagePortMain(port), {
    version: process.env.FLIGHT_DECK_VERSION ?? '0.0.0',
    platform: process.platform,
    arch: process.arch,
  }, {
    cacheDir: process.env.FLIGHT_DECK_CACHE,
    logsDir: process.env.FLIGHT_DECK_LOGS,
    metadata: { server: process.env.FLIGHT_DECK_METADATA_URL },
    frames: started(frames),
  })
  port.start()
})
