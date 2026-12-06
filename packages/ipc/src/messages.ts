// What goes over the port. A request carries an id; its response carries the same id.

/** A request from the client. */
export interface RequestMessage {
  /** Marks a request. */
  kind: 'request'
  /** Pairs the request with its response. */
  id: number
  /** The request's name in the contract. */
  method: string
  /** What the request takes. */
  params: unknown
}

/** A failure as it travels: plain data, since Error objects lose their class on the way. */
export interface RemoteErrorData {
  /** A stable code the caller can act on. */
  code: string
  /** What went wrong, for people. */
  message: string
}

/** The answer to a request: its result, or why it failed. */
export type ResponseMessage
  = | { kind: 'response', id: number, ok: true, result: unknown }
    | { kind: 'response', id: number, ok: false, error: RemoteErrorData }

/** An event the server sends on its own. */
export interface EventMessage {
  /** Marks an event. */
  kind: 'event'
  /** The event's name in the contract. */
  name: string
  /** What it carries. */
  payload: unknown
}

export type Message = RequestMessage | ResponseMessage | EventMessage

const KINDS = new Set<unknown>(['request', 'response', 'event'])

/**
 * Tells whether a value is one of our messages, so that anything else on the port is ignored.
 *
 * @param value what arrived
 * @returns true for a message of this protocol
 */
export function isMessage(value: unknown): value is Message {
  return typeof value === 'object' && value !== null && KINDS.has((value as { kind?: unknown }).kind)
}
