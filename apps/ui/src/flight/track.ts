// The way the vehicle flew, as Flight Data's map draws it: how often it was cleared.
import { type Ref, ref } from 'vue'
import { injectable } from '../injectable'

/**
 * The times it was cleared.
 *
 * @returns them
 */
function createCleared(): Ref<number> {
  return ref(0)
}

/** The times it was cleared: what makes and provides it, what injects it, and its key. */
export const [provideCleared, useCleared, CLEARED] = injectable('track', createCleared, createCleared)
