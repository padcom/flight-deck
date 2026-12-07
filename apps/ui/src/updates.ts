// The app's updates, which are the desktop shell's to look for, fetch and install: how they are, and what is asked of them,
// through what its preload script gives the page (nothing in a browser or a test).
import { type ShallowRef, shallowRef } from 'vue'
import { injectable } from './injectable'

/** How the updates are. */
export type UpdateState
  = | { kind: 'idle' | 'checking' | 'current' }
    | { kind: 'available' | 'ready', version: string }
    | { kind: 'fetching', version: string, percent: number }
    | { kind: 'failed', why: string }

/** The shell's updates. */
export interface ShellUpdates {
  /** Asks how they are, or something of them. */
  ask(what: 'state' | 'check' | 'fetch' | 'install'): void
  /** Follows how they are. */
  onState(listener: (state: UpdateState) => void): void
}

declare global {
  interface Window {
    /** The shell's updates. */
    flightDeckUpdates?: ShellUpdates
  }
}

/** The updates. */
export interface UpdateStore {
  /** How they are. */
  state: ShallowRef<UpdateState>
  /** Asks something of them. */
  ask(what: 'check' | 'fetch' | 'install'): void
}

/**
 * The updates.
 *
 * @param shell the shell's, when there is one
 * @returns them
 */
export function createUpdates(shell: ShellUpdates | undefined): UpdateStore {
  const state = shallowRef<UpdateState>({ kind: 'idle' })
  shell?.onState(now => {
    state.value = now
  })
  shell?.ask('state')

  return { state, ask: what => shell?.ask(what) }
}

/** The updates: what provides them, what injects them, and their key. */
export const [provideUpdates, useUpdates, UPDATES] = injectable('updates', createUpdates)
