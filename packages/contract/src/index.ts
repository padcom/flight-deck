// The contract between the UI and the backend: every request the UI may make, with its parameters and result, and every
// event the backend may send. Types only, so both sides agree at compile time. Bump CONTRACT_VERSION on any change that
// isn't backward compatible.

/** The version of this contract; the UI refuses a backend that speaks another one. */
export const CONTRACT_VERSION = 1

/** What the backend says about itself. */
export interface AppInfo {
  /** The product's name. */
  name: string
  /** The application's version. */
  version: string
  /** The contract version the backend speaks. */
  contract: number
  /** The operating system (Node's `process.platform`). */
  platform: string
  /** The processor architecture (Node's `process.arch`). */
  arch: string
}

/** A line the backend logs for the UI to show. */
export interface LogEntry {
  /** When it happened, in milliseconds since the epoch. */
  at: number
  /** How serious it is. */
  level: 'debug' | 'info' | 'warn' | 'error'
  /** What happened. */
  text: string
}

/** Every request: its name, what it takes and what it gives back. */
export interface Requests {
  /** Who the backend is. */
  'app.info': { params: undefined, result: AppInfo }
}

/** Every event the backend sends without being asked. */
export interface Events {
  /** A log line. */
  'app.log': LogEntry
}
