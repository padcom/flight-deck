// Waiting: a delay that an abort signal cuts short, and a deadline on a promise.

/** A wait was aborted. */
export class AbortError extends Error {
  /**
   * An abort.
   *
   * @param message what was aborted
   */
  constructor(message = 'aborted') {
    super(message)
    this.name = 'AbortError'
  }
}

/** A promise didn't settle in time. */
export class TimeoutError extends Error {
  /**
   * A timeout.
   *
   * @param ms how long it was given
   */
  constructor(readonly ms: number) {
    super(`timed out after ${ms} ms`)
    this.name = 'TimeoutError'
  }
}

/**
 * Resolves after `ms`, or rejects with an `AbortError` as soon as `signal` aborts.
 *
 * @param ms how long
 * @param signal cuts it short
 * @returns when the time has passed
 */
export function delay(ms: number, signal: AbortSignal | null = null): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer: { handle?: ReturnType<typeof setTimeout> } = {}
    const onAbort = (): void => {
      clearTimeout(timer.handle)
      reject(new AbortError())
    }
    if (signal?.aborted) {
      onAbort()

      return
    }
    timer.handle = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * `work`'s outcome, or a `TimeoutError` when it takes longer than `ms` (the work isn't stopped, just not waited for).
 *
 * @param work the promise
 * @param ms how long to wait
 * @returns its value
 */
export async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  const timer: { handle?: ReturnType<typeof setTimeout> } = {}
  const timeout = new Promise<never>((_resolve, reject) => {
    timer.handle = setTimeout(() => reject(new TimeoutError(ms)), ms)
  })
  try {
    return await Promise.race([work, timeout])
  } finally {
    clearTimeout(timer.handle)
  }
}
