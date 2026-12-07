// The vehicle's mission as the UI asks for it: read and written through the backend, with how far a transfer is.
import type { ControlOutcome, MissionItem, MissionKind, MissionProgress, MissionReadOutcome } from '@flight-deck/contract'
import { type ShallowRef, shallowRef } from 'vue'
import { injectable } from '../injectable'
import type { BackendClient } from './client'

/** The vehicle's mission. */
export interface MissionStore {
  /** How far the transfer under way is, or null when there is none. */
  readonly progress: ShallowRef<Omit<MissionProgress, 'system'> | null>
  /** Reads the vehicle's mission, or another of its lists. */
  read(kind?: MissionKind): Promise<MissionReadOutcome>
  /** Writes a mission, or another list, to the vehicle. */
  write(items: MissionItem[], kind?: MissionKind): Promise<ControlOutcome>
  /** Stops following the backend. */
  dispose(): void
}

/**
 * The vehicle's mission, over the backend client.
 *
 * @param client the client
 * @returns the store
 */
export function createMissionStore(client: BackendClient): MissionStore {
  const progress: MissionStore['progress'] = shallowRef(null)
  const off = client.on('mission.progress', ({ stage, done, total }) => {
    if (progress.value !== null) {
      progress.value = { stage, done, total }
    }
  })
  const follow = async <T>(stage: 'read' | 'write', request: () => Promise<T>): Promise<T> => {
    progress.value = { stage, done: 0, total: 0 }

    try {
      return await request()
    } finally {
      progress.value = null
    }
  }

  return {
    progress,
    read: (kind = 'mission') => follow('read', () => client.request('mission.read', { kind })),
    write: (items, kind = 'mission') => follow('write', () => client.request('mission.write', { items, kind })),
    dispose: off,
  }
}

/** The mission store: what makes and provides it, what injects it, and its key. */
export const [provideMission, useMission, MISSION] = injectable('mission store', createMissionStore)
