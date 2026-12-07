import { type Ref, ref } from 'vue'
import { injectable } from '../injectable'

/**
 * Where the map was pressed: nowhere yet.
 *
 * @returns the place
 */
function createPressed(): Ref<{ lat: number, lon: number } | null> {
  return ref(null)
}

/** Where the map was pressed: what makes and provides it, what injects it, and its key. */
export const [providePressed, usePressed, PRESSED] = injectable('place', createPressed, createPressed)
