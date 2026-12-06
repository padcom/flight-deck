// The tools of Setup that open a serial port of their own, as the UI has them: the ports there are, and each tool's store.
import type { SerialPortInfo } from '@flight-deck/contract'
import { type InjectionKey, type ShallowRef, inject, shallowRef } from 'vue'
import type { BackendClient } from './client'
import { type SikStore, createSikStore } from './sik'

/** The tools. */
export interface ToolsStore {
  /** The computer's serial ports, as they were listed last. */
  ports: ShallowRef<readonly SerialPortInfo[]>
  /** Lists the ports. */
  list(): Promise<void>
  /** The SiK radios. */
  sik: SikStore
}

/**
 * The store over a backend client.
 *
 * @param client the backend client
 * @returns the store
 */
export function createToolsStore(client: Pick<BackendClient, 'request'>): ToolsStore {
  const ports = shallowRef<readonly SerialPortInfo[]>([])

  return {
    ports,
    list: async () => {
      ports.value = await client.request('link.ports')
    },
    sik: createSikStore(client, shallowRef({ path: '', baud: 57_600 })),
  }
}

/** Where the store is provided. */
export const TOOLS: InjectionKey<ToolsStore> = Symbol('tools')

/**
 * The tools the app provided.
 *
 * @returns the store
 */
export function useTools(): ToolsStore {
  const store = inject(TOOLS)
  if (store === undefined) {
    throw new Error('No tools were provided')
  }

  return store
}
