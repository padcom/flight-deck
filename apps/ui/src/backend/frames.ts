// The frame path in the UI (docs/ELECTRON-UI.md, "Telemetry: two paths"): the backend's frames, taken off their own port into
// one reader (@flight-deck/telemetry) with no reactivity, for the drawing components to read in their requestAnimationFrame
// loops. Without a frame port (a test, a plain browser) the reader stays empty and the screens draw from the reactive state.
import type { Port } from '@flight-deck/ipc'
import { FrameReader } from '@flight-deck/telemetry'
import { type InjectionKey, inject } from 'vue'

/** The frames, for the drawing components. */
export interface FrameStore {
  /** The last frame. */
  reader: FrameReader
  /** Stops taking frames. */
  dispose(): void
}

/**
 * The store over the frame path's port.
 *
 * @param port the port, or null without one
 * @returns the store
 */
export function createFrameStore(port: Port | null): FrameStore {
  const reader = new FrameReader()
  const stop = port?.listen(message => reader.take(message))

  return { reader, dispose: () => stop?.() }
}

/** Where the store is provided. */
export const FRAMES: InjectionKey<FrameStore> = Symbol('frames')

/**
 * The frame store the app provided, or an empty one.
 *
 * @returns the store
 */
export function useFrames(): FrameStore {
  return inject(FRAMES, null) ?? createFrameStore(null)
}
