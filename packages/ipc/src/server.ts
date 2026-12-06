import { HandlerError } from './errors'
import { isMessage, type EventMessage, type RemoteErrorData, type RequestMessage } from './messages'
import type { Port } from './port'
import type { EventMap, RequestMap } from './types'

/** A handler for each request of a contract. */
export type Handlers<R extends RequestMap<R>> = {
  [M in keyof R]: (params: R[M]['params']) => R[M]['result'] | Promise<R[M]['result']>
}

/**
 * Turns whatever a handler threw into data that can travel.
 *
 * @param error what was thrown
 * @returns its code and message
 */
function toErrorData(error: unknown): RemoteErrorData {
  if (error instanceof HandlerError) {
    return { code: error.code, message: error.message }
  }

  return { code: 'failed', message: error instanceof Error ? error.message : String(error) }
}

/** The backend's side: answers requests and sends events. */
export class Server<R extends RequestMap<R>, E extends EventMap<E>> {
  private readonly stop: () => void

  /**
   * Starts answering on a port.
   *
   * @param port where the client is
   * @param handlers what answers each request
   */
  constructor(private readonly port: Port, private readonly handlers: Handlers<R>) {
    this.stop = port.listen(message => {
      if (isMessage(message) && message.kind === 'request') {
        void this.answer(message)
      }
    })
  }

  /**
   * Sends an event.
   *
   * @param name the event's name
   * @param payload what it carries
   */
  emit<N extends keyof E & string>(name: N, payload: E[N]): void {
    const message: EventMessage = { kind: 'event', name, payload }
    this.port.postMessage(message)
  }

  /** Stops answering. */
  close(): void {
    this.stop()
  }

  /**
   * Runs the request's handler and sends its result or failure back.
   *
   * @param message the request
   */
  private async answer(message: RequestMessage): Promise<void> {
    const { id, method, params } = message
    if (!Object.hasOwn(this.handlers, method)) {
      const error = { code: 'unknown-method', message: `No such request: ${method}` }
      this.port.postMessage({ kind: 'response', id, ok: false, error })

      return
    }
    const handler = this.handlers[method as keyof R] as (params: unknown) => unknown
    try {
      const result = await handler(params)
      this.port.postMessage({ kind: 'response', id, ok: true, result })
    } catch (error) {
      this.port.postMessage({ kind: 'response', id, ok: false, error: toErrorData(error) })
    }
  }
}

/**
 * Makes a server on a port.
 *
 * @param port where the client is
 * @param handlers what answers each request
 * @returns the server
 */
export function createServer<R extends RequestMap<R>, E extends EventMap<E>>(port: Port, handlers: Handlers<R>): Server<R, E> {
  return new Server<R, E>(port, handlers)
}
