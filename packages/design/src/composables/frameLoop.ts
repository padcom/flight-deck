// A requestAnimationFrame loop for the duration of a component: what the instruments and the map draw the frame path with
// (docs/ELECTRON-UI.md, "Telemetry: two paths"). The callback reads the latest values and writes the DOM itself, with no
// reactivity in between. Where there is no requestAnimationFrame (a test's DOM), nothing runs.
import { onBeforeUnmount, onMounted } from 'vue'

/**
 * Runs `draw` once per animation frame while the component is mounted. Call it in a component's `setup`.
 *
 * @param draw called with the frame's time (ms, the page's clock)
 */
export function useFrameLoop(draw: (now: number) => void): void {
  let handle: number | null = null
  const step = (now: number): void => {
    draw(now)
    handle = requestAnimationFrame(step)
  }
  onMounted(() => {
    if (typeof requestAnimationFrame === 'function') {
      handle = requestAnimationFrame(step)
    }
  })
  onBeforeUnmount(() => {
    if (handle !== null) {
      cancelAnimationFrame(handle)
    }
  })
}
