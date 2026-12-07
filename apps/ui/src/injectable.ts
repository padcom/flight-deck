// State a component provides to those under it (VueUse's createInjectionState): what is missing is said, instead of undefined.
import { createInjectionState } from '@vueuse/core'
import type { InjectionKey } from 'vue'

/**
 * State that is provided and injected.
 *
 * @param name what it is
 * @param create makes it
 * @param otherwise what is injected where none was provided (none: that is an error)
 * @returns what makes and provides it, what injects it, and its key
 */
export function injectable<A extends unknown[], R, O = never>(
  name: string,
  create: (...args: A) => R,
  otherwise: () => O = () => {
    throw new Error(`No ${name} was provided`)
  },
): readonly [provide: (...args: A) => R, use: () => R | O, key: InjectionKey<R>] {
  const key: InjectionKey<R> = Symbol(name)
  const [provide, inject] = createInjectionState(create, { injectionKey: key })

  return [provide, () => inject() ?? otherwise(), key]
}
