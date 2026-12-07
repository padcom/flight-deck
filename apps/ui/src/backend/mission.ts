// The vehicle's mission as the UI asks for it: read and written through the backend, with how far a transfer is.
import type { ControlOutcome, MissionItem, MissionKind, MissionProgress, MissionReadOutcome } from '@flight-deck/contract'
import { type ShallowRef, shallowRef } from 'vue'
import { injectable } from '../injectable'
import type { BackendClient } from './client'

/** What a vehicle holds (null: not known). */
export type Held = Readonly<Record<MissionKind, readonly MissionItem[] | null>>

/** What is known at first. */
export const NOT_HELD: Held = { mission: null, fence: null, rally: null }

/** The vehicle's mission. */
export interface MissionStore {
  /** How far the transfer under way is, or null when there is none. */
  readonly progress: ShallowRef<Omit<MissionProgress, 'system'> | null>
  /** What the vehicle holds, as far as it was read or written since it was connected (null: not known). */
  readonly held: ShallowRef<Held>
  /** Forgets what is held: another vehicle is connected, or none. */
  forget(): void
  /** Reads the vehicle's mission, or another of its lists. */
  read(kind?: MissionKind): Promise<MissionReadOutcome>
  /** Writes a mission, or another list, to the vehicle. */
  write(items: MissionItem[], kind?: MissionKind): Promise<ControlOutcome>
  /** Stops the transfer under way. */
  stop(): Promise<ControlOutcome>
  /** Stops following the backend. */
  dispose(): void
}

/** Takes what a vehicle holds. */
type Take = (items: readonly MissionItem[] | null) => void

/**
 * What holds what the vehicle does.
 *
 * @returns what is held, what forgets it, and what begins to note a list (nothing is taken once another vehicle is connected)
 */
function holder(): Pick<MissionStore, 'held' | 'forget'> & { note(kind: MissionKind): Take } {
  const held: MissionStore['held'] = shallowRef(NOT_HELD)
  let vehicle = 0

  return {
    held,
    forget: () => {
      vehicle += 1
      held.value = NOT_HELD
    },
    note: kind => {
      const of = vehicle

      return items => {
        held.value = of === vehicle ? { ...held.value, [kind]: items } : held.value
      }
    },
  }
}

/** Follows a transfer. */
type Follow = <T>(stage: 'read' | 'write', request: () => Promise<T>) => Promise<T>

/**
 * What follows how far a transfer is.
 *
 * @param client the client
 * @returns how far it is, what follows one, and what stops following the backend
 */
function follower(client: BackendClient): Pick<MissionStore, 'progress' | 'dispose'> & { follow: Follow } {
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

  return { progress, follow, dispose: off }
}

/**
 * The vehicle's mission, over the backend client.
 *
 * @param client the client
 * @returns the store
 */
export function createMissionStore(client: BackendClient): MissionStore {
  const { progress, follow, dispose } = follower(client)
  const { held, forget, note } = holder()

  return {
    progress, held, forget, dispose,
    stop: () => client.request('mission.stop'),
    read: async (kind = 'mission') => {
      const take = note(kind)
      const outcome = await follow('read', () => client.request('mission.read', { kind }))
      if (outcome.ok) {
        take(outcome.items)
      }

      return outcome
    },
    write: async (items, kind = 'mission') => {
      const take = note(kind)
      const outcome = await follow('write', () => client.request('mission.write', { items, kind }))
      // One that failed half way leaves a mixture.
      take(outcome.ok ? items : null)

      return outcome
    },
  }
}

/** The mission store: what makes and provides it, what injects it, and its key. */
export const [provideMission, useMission, MISSION] = injectable('mission store', createMissionStore)
