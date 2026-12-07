// The OSD's screens of parameters (5 and 6), as the UI has them: their rows as they were read.
import type { ControlOutcome, OsdSlot } from '@flight-deck/contract'
import { type ShallowRef, shallowRef } from 'vue'
import type { ToolClient } from './toolStores'

/** The rows, for the page and the commands. */
export interface OsdStore {
  /** The rows read, by screen. */
  slots: ShallowRef<Readonly<Record<number, readonly OsdSlot[]>>>
  /** Whether the vehicle is being asked. */
  busy: ShallowRef<boolean>
  /** Reads a screen's rows. */
  read(screen: number): Promise<ControlOutcome>
  /** Gives a row its parameter, and reads the rows again. */
  set(screen: number, slot: OsdSlot): Promise<ControlOutcome>
}

/**
 * The rows over a backend client.
 *
 * @param client the client
 * @returns the store
 */
export function createOsdStore(client: ToolClient): OsdStore {
  const slots = shallowRef<Readonly<Record<number, readonly OsdSlot[]>>>({})
  const busy = shallowRef(false)
  const during = async (work: () => Promise<ControlOutcome>): Promise<ControlOutcome> => {
    busy.value = true

    try {
      return await work()
    } finally {
      busy.value = false
    }
  }
  const read = (screen: number): Promise<ControlOutcome> => during(async () => {
    const result = await client.request('osd.slots', { screen })
    if (result.ok) {
      slots.value = { ...slots.value, [screen]: result.slots }
    }

    return result.ok ? { ok: true } : result
  })

  return {
    slots, busy, read,
    set: async (screen, slot) => {
      const outcome = await during(() => client.request('osd.slot', { screen, ...slot }))

      return outcome.ok ? read(screen) : outcome
    },
  }
}
