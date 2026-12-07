// The camera of the 3D map, as the user turns it.
import { clamp } from '@flight-deck/ui-map'
import { useEventListener } from '@vueuse/core'
import { type Ref, type ShallowRef, ref } from 'vue'
import type { Camera } from './matrix'

/** How far it turns for a pixel (°), and how much farther it goes for a pixel of the wheel. */
const [TURN, WHEEL] = [0.3, 0.0015]

/** How near and how far it may be (m), and how far down it may look (°). */
const [NEAREST, FARTHEST, LEAST_TILT, MOST_TILT] = [30, 30_000, 5, 89]

/** What the keys do: which way (°), how far down (°), and how much farther. */
const KEYS: Record<string, readonly [heading: number, tilt: number, farther: number]> = {
  'ArrowLeft': [-5, 0, 1], 'ArrowRight': [5, 0, 1], 'ArrowUp': [0, 5, 1], 'ArrowDown': [0, -5, 1],
  '+': [0, 0, 0.8], '-': [0, 0, 1.25],
}

/**
 * A camera that was turned.
 *
 * @param camera the camera
 * @param heading how far round (°)
 * @param tilt how far down (°)
 * @param farther how much farther
 * @returns the camera
 */
export function turned(camera: Camera, heading: number, tilt: number, farther: number): Camera {
  return {
    heading: (camera.heading + heading + 360) % 360,
    tilt: clamp(camera.tilt + tilt, LEAST_TILT, MOST_TILT),
    distance: clamp(camera.distance * farther, NEAREST, FARTHEST),
  }
}

/**
 * The camera, turned by the mouse and the keys.
 *
 * @param canvas what they act on
 * @returns the camera
 */
export function useCamera(canvas: Readonly<ShallowRef<HTMLElement | null>>): Ref<Camera> {
  const camera = ref<Camera>({ heading: 0, tilt: 35, distance: 400 })
  const turn = (heading: number, tilt: number, farther: number): void => {
    camera.value = turned(camera.value, heading, tilt, farther)
  }
  useEventListener(canvas, 'pointerdown', event => canvas.value?.setPointerCapture(event.pointerId))
  useEventListener(canvas, 'pointermove', event => {
    if (event.buttons !== 0) {
      turn(event.movementX * TURN, event.movementY * TURN, 1)
    }
  })
  useEventListener(canvas, 'wheel', event => {
    event.preventDefault()
    turn(0, 0, Math.exp(event.deltaY * WHEEL))
  }, { passive: false })
  useEventListener(canvas, 'keydown', event => {
    const change = KEYS[event.key]
    if (change !== undefined) {
      event.preventDefault()
      turn(...change)
    }
  })

  return camera
}
