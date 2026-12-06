// The globals every JavaScript runtime the app uses provides (Node, Electron's utility process, workers, the renderer).
// `pure` packages see only these: no DOM, no Node APIs.
declare function setTimeout(handler: () => void, ms?: number): unknown
declare function clearTimeout(handle: unknown): void
declare function queueMicrotask(callback: () => void): void
declare function structuredClone<T>(value: T): T

declare const console: {
  log(...data: unknown[]): void
  warn(...data: unknown[]): void
  error(...data: unknown[]): void
}

declare class TextEncoder {
  encode(input?: string): Uint8Array
}

declare class TextDecoder {
  constructor(label?: string)
  decode(input?: ArrayBufferView | ArrayBuffer): string
}

declare function setInterval(handler: () => void, ms?: number): unknown
declare function clearInterval(handle: unknown): void

declare class AbortSignal {
  readonly aborted: boolean
  readonly reason: unknown
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void
  removeEventListener(type: 'abort', listener: () => void): void
  static timeout(ms: number): AbortSignal
}

declare class AbortController {
  readonly signal: AbortSignal
  abort(reason?: unknown): void
}

declare const crypto: {
  getRandomValues<T extends ArrayBufferView>(array: T): T
}

declare const performance: {
  now(): number
}
