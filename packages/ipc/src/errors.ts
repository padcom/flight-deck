import type { RemoteErrorData } from './messages'

/** A request that failed on the other side, or never got an answer. */
export class RemoteError extends Error {
  /** A stable code for the failure: `unknown-method`, `timeout`, `closed`, `failed` or one the handler chose. */
  readonly code: string

  /**
   * Makes the error from what travelled.
   *
   * @param data the failure's code and message
   */
  constructor(data: RemoteErrorData) {
    super(data.message)
    this.name = 'RemoteError'
    this.code = data.code
  }
}

/** An error a handler throws to choose the code the client sees. */
export class HandlerError extends Error {
  readonly code: string

  /**
   * Makes the error.
   *
   * @param code the code the client sees
   * @param message what went wrong
   */
  constructor(code: string, message: string) {
    super(message)
    this.name = 'HandlerError'
    this.code = code
  }
}
