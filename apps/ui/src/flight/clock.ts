// The time now, as a ref that moves on every period while the component that asks for it is mounted: what makes a value that
// has stopped coming turn stale on the screen (ages are worked out from it), with no change of the vehicle's state.
import { type Ref, onBeforeUnmount, onMounted, ref } from 'vue'

/**
 * The time now (ms), updated every `periodMs`. Call it in a component's `setup`.
 *
 * @param periodMs how often it moves
 * @param clock the clock
 * @returns the ref
 */
export function useNow(periodMs = 1000, clock: () => number = Date.now): Readonly<Ref<number>> {
  const now = ref(clock())
  let timer: ReturnType<typeof setInterval> | undefined = undefined
  onMounted(() => {
    timer = setInterval(() => {
      now.value = clock()
    }, periodMs)
  })
  onBeforeUnmount(() => clearInterval(timer))

  return now
}
