// Where Flight Data's map was pressed last, for the menu that opens there.
import { type InjectionKey, type Ref, inject, ref } from 'vue'

/** Where it is provided. */
export const PRESSED: InjectionKey<Ref<{ lat: number, lon: number } | null>> = Symbol('pressed')

/**
 * Where the map was pressed, as the app provided it.
 *
 * @returns the place, or null before it was
 */
export function usePressed(): Ref<{ lat: number, lon: number } | null> {
  return inject(PRESSED, () => ref(null), true)
}
