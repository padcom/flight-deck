import { RemoteError } from './errors'
import { isMessage, type Message, type RequestMessage, type ResponseMessage } from './messages'
import type { Port } from './port'
import type { EventMap, ParamsArgs, RequestMap } from './types'

/** How long a request waits for its answer by default (ms). */
export const DEFAULT_TIMEOUT_MS = 30_000

/** Options for a client. */
export interface ClientOptions {
  /** How long a request waits for its answer (ms). */
  timeoutMs?: number
  /** The requests that wait as long as it takes: the server ends them itself. */
  patient?: ReadonlySet<string>
}

/** A request waiting for its answer. */
interface Pending {
  /** Settles the request with its result. */
  resolve: (result: unknown) => void
  /** Settles the request with a failure. */
  reject: (error: RemoteError) => void
  /** The timer that gives up on it. */
  timer: ReturnType<typeof setTimeout> | undefined
}

type Listener = (payload: never) => void

/** The UI's side: makes requests and hears events. */
export class Client<R extends RequestMap<R>, E extends EventMap<E>> {
  private readonly pending = new Map<number, Pending>()
  private readonly listeners = new Map<string, Set<Listener>>()
  private readonly timeoutMs: number
  private readonly patient: ReadonlySet<string>
  private readonly stop: () => void
  private nextId = 1
  private closed = false

  /**
   * Starts listening on a port.
   *
   * @param port where the server is
   * @param options the client's options
   */
  constructor(private readonly port: Port, options: ClientOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.patient = options.patient ?? new Set()
    this.stop = port.listen(message => {
      if (isMessage(message)) {
        this.receive(message)
      }
    })
  }

  /**
   * Makes a request.
   *
   * @param method the request's name
   * @param args its parameters, unless it takes none
   * @returns its result; rejects with a RemoteError
   */
  request<M extends keyof R & string>(method: M, ...args: ParamsArgs<R[M]['params']>): Promise<R[M]['result']> {
    if (this.closed) {
      return Promise.reject(new RemoteError({ code: 'closed', message: 'The client is closed' }))
    }
    const id = this.nextId++
    const message: RequestMessage = { kind: 'request', id, method, params: args[0] }

    return new Promise((resolve, reject) => {
      const timer = this.patient.has(method)
        ? undefined
        : setTimeout(() => {
          this.pending.delete(id)
          reject(new RemoteError({ code: 'timeout', message: `No answer to ${method} within ${this.timeoutMs} ms` }))
        }, this.timeoutMs)
      this.pending.set(id, { resolve: resolve as (result: unknown) => void, reject, timer })
      this.port.postMessage(message)
    })
  }

  /**
   * Listens for an event.
   *
   * @param name the event's name
   * @param listener called with each payload
   * @returns a function that stops listening
   */
  on<N extends keyof E & string>(name: N, listener: (payload: E[N]) => void): () => void {
    const set = this.listeners.get(name) ?? new Set()
    this.listeners.set(name, set)
    set.add(listener as Listener)

    return () => set.delete(listener as Listener)
  }

  /** Stops listening to the port and fails the requests still waiting. */
  close(): void {
    this.closed = true
    this.stop()

    for (const [id, waiting] of this.pending) {
      clearTimeout(waiting.timer)
      waiting.reject(new RemoteError({ code: 'closed', message: 'The client was closed' }))
      this.pending.delete(id)
    }
  }

  /**
   * Handles what the server sent.
   *
   * @param message a message of this protocol
   */
  private receive(message: Message): void {
    if (message.kind === 'event') {
      this.deliver(message.name, message.payload)
    } else if (message.kind === 'response') {
      this.settle(message)
    }
  }

  /**
   * Gives an event to its listeners.
   *
   * @param name the event's name
   * @param payload what it carries
   */
  private deliver(name: string, payload: unknown): void {
    for (const listener of this.listeners.get(name) ?? []) {
      listener(payload as never)
    }
  }

  /**
   * Settles the request a response answers, if it is still waiting.
   *
   * @param response the response
   */
  private settle(response: ResponseMessage): void {
    const waiting = this.pending.get(response.id)
    if (waiting === undefined) {
      return
    }
    this.pending.delete(response.id)
    clearTimeout(waiting.timer)

    if (response.ok) {
      waiting.resolve(response.result)
    } else {
      waiting.reject(new RemoteError(response.error))
    }
  }
}

/**
 * Makes a client on a port.
 *
 * @param port where the server is
 * @param options the client's options
 * @returns the client
 */
export function createClient<R extends RequestMap<R>, E extends EventMap<E>>(
  port: Port,
  options: ClientOptions = {},
): Client<R, E> {
  return new Client<R, E>(port, options)
}
