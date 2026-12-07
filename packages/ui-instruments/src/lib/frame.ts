// The HUD's fast-moving values from the frame path (docs/ELECTRON-UI.md, "Telemetry: two paths"): the app gives the HUD a
// function that reads them, and the HUD writes them into its own SVG in its requestAnimationFrame loop, past Vue: the horizon's
// roll and pitch, and the numbers of the speed, altitude and heading boxes. What is stale or missing is still the model's (the
// reactive path): a value the frame doesn't have is left as the model drew it.
import { formatNumber } from './format'
import { tapeMove } from './tape'

/** The HUD's values of one frame. A value not known is undefined. */
export interface HudFrame {
  /** One more for every new frame: a frame already drawn is not drawn again. */
  seq: number
  /** Roll in degrees, positive right wing down. */
  roll?: number | undefined
  /** Pitch in degrees, positive nose up. */
  pitch?: number | undefined
  /** Heading in degrees, 0 to 360. */
  heading?: number | undefined
  /** Ground speed in metres per second. */
  speed?: number | undefined
  /** Height above home in metres. */
  altitude?: number | undefined
}

/** Reads the latest frame, or null when there is none (no vehicle). */
export type HudFrameSource = () => HudFrame | null

/**
 * A heading as the heading box shows it.
 *
 * @param degrees the heading
 * @returns three digits and a degree sign (`090°`)
 */
export function headingText(degrees: number): string {
  return `${String(((Math.round(degrees) % 360) + 360) % 360).padStart(3, '0')}°`
}

/**
 * A value, made into text when it is known.
 *
 * @param value the value
 * @param text how it is shown
 * @returns the text, or undefined
 */
function shown(value: number | undefined, text: (value: number) => string): string | undefined {
  return value === undefined || !Number.isFinite(value) ? undefined : text(value)
}

// What a frame writes, by the element's `data-hud` name: the attribute (null: its text), and the value.
const WRITES = new Map<string, [string | null, (f: HudFrame) => string | undefined]>([
  ['roll', ['transform', (f: HudFrame) => shown(f.roll, roll => `rotate(${-roll} 210 145)`)]],
  ['wings', ['transform', (f: HudFrame) => shown(f.roll, roll => `rotate(${roll} 210 145)`)]],
  ['pitch', ['transform', (f: HudFrame) => shown(f.pitch, pitch => `translate(0 ${pitch * 5})`)]],
  ['speed', [null, (f: HudFrame) => shown(f.speed, speed => formatNumber(speed, 1))]],
  ['altitude', [null, (f: HudFrame) => shown(f.altitude, altitude => formatNumber(altitude, 0))]],
  ['speed-tape', ['transform', (f: HudFrame) => shown(f.speed, speed => tapeMove('speed', speed))]],
  ['altitude-tape', ['transform', (f: HudFrame) => shown(f.altitude, altitude => tapeMove('altitude', altitude))]],
  ['heading-tape', ['transform', (f: HudFrame) => shown(f.heading, heading => tapeMove('heading', heading))]],
  ['heading', [null, (f: HudFrame) => shown(f.heading, headingText)]],
])

/**
 * Writes a value into an element: an attribute, or its text (into the text node Vue made, so Vue's next change of it is seen).
 *
 * @param element the element
 * @param attribute the attribute, or null for the text
 * @param value the value
 */
function write(element: Element, attribute: string | null, value: string): void {
  if (attribute !== null) {
    element.setAttribute(attribute, value)
  } else if (element.firstChild === null) {
    element.textContent = value
  } else {
    element.firstChild.nodeValue = value
  }
}

/**
 * Draws a frame's values into the HUD's SVG.
 *
 * @param root the HUD's SVG
 * @param frame the values
 */
export function drawHudFrame(root: ParentNode, frame: HudFrame): void {
  for (const [name, [attribute, value]] of WRITES) {
    const text = value(frame)
    const element = text === undefined ? null : root.querySelector(`[data-hud="${name}"]`)
    if (element !== null) {
      write(element, attribute, text!)
    }
  }
}
