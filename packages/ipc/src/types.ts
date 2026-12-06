/** One request of a contract: what it takes and what it gives back. */
export interface RequestShape {
  /** What the request takes. */
  params: unknown
  /** What it gives back. */
  result: unknown
}

/** The shape of a contract's requests: each name maps to its parameters and result. */
export type RequestMap<R> = Record<keyof R, RequestShape>

/** The shape of a contract's events: each name maps to its payload. */
export type EventMap<E> = Record<keyof E, unknown>

/** The arguments of a request: none when it takes `undefined`. */
export type ParamsArgs<P> = undefined extends P ? [params?: P] : [params: P]
