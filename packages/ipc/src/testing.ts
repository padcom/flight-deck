import type { Port } from './port'

/**
 * Two ports joined to each other in memory, for tests: what one sends, the other receives, asynchronously and cloned, as
 * a real message channel does.
 *
 * @returns the two ends
 */
export function portPair(): [Port, Port] {
  const listeners: [Set<(message: unknown) => void>, Set<(message: unknown) => void>] = [new Set(), new Set()]
  const end = (mine: 0 | 1): Port => ({
    postMessage(message) {
      const copy = structuredClone(message)
      queueMicrotask(() => {
        for (const listener of listeners[mine === 0 ? 1 : 0]) {
          listener(copy)
        }
      })
    },
    listen(listener) {
      listeners[mine].add(listener)

      return () => listeners[mine].delete(listener)
    },
  })

  return [end(0), end(1)]
}
