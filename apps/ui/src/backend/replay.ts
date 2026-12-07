// The recordings of links as the UI has them: those on this computer, and the one that is played.
import type { ControlOutcome, FtpData, Recording, ReplayState } from '@flight-deck/contract'
import { type ShallowRef, shallowRef } from 'vue'
import type { ToolClient } from './toolStores'

/** The recordings. */
export interface ReplayStore {
  /** Where the one that is played is, or null when none is. */
  state: ShallowRef<ReplayState | null>
  /** Those on this computer, or null until they were listed. */
  recordings: ShallowRef<readonly Recording[] | null>
  /** Takes one to play. */
  load(name: string, data: Uint8Array): Promise<ControlOutcome>
  /** Plays it at a speed (0 pauses). */
  play(speed: number): Promise<ControlOutcome>
  /** Goes to a place in it (s). */
  seek(position: number): Promise<ControlOutcome>
  /** Lists those on this computer. */
  list(): Promise<void>
  /** Reads one of them. */
  read(name: string): Promise<FtpData>
}

/**
 * The recordings over a backend client.
 *
 * @param client the client
 * @param offs takes what stops following it
 * @returns the store
 */
export function createReplayStore(client: ToolClient, offs: (() => void)[]): ReplayStore {
  const state = shallowRef<ReplayState | null>(null)
  const recordings = shallowRef<readonly Recording[] | null>(null)
  offs.push(client.on('replay.state', now => {
    state.value = now
  }))

  return {
    state, recordings,
    load: (name, data) => client.request('replay.load', { name, data }),
    play: speed => client.request('replay.play', { speed }),
    seek: position => client.request('replay.seek', { position }),
    list: async () => {
      recordings.value = await client.request('recordings.list')
    },
    read: name => client.request('recordings.read', { name }),
  }
}
