// The cameras a survey can be made for: Mission Planner's (camerasBuiltin.xml), without the two whose lens it does not know.

/** A camera. */
export interface Camera {
  /** The lens (mm). */
  focal: number
  /** The sensor's width (mm). */
  sensorWidth: number
  /** The sensor's height (mm). */
  sensorHeight: number
  /** How many pixels wide its pictures are. */
  pixels: number
}

// Name, lens, sensor width and height, pixels across.
const ROWS: readonly (readonly [string, number, number, number, number])[] = [
  ['Nikon aw100', 5, 6.16, 4.62, 4608],
  ['Canon SX230 HS', 5, 6.16, 4.62, 4000],
  ['Samsung s860', 6.3, 5.76, 4.29, 3264],
  ['Canon SX260-SX280', 4.5, 6.17, 4.55, 4000],
  ['Nex5 25mm', 25, 23.4, 15.6, 4592],
  ['Nex5 16mm', 16, 23.4, 15.6, 4592],
  ['Nex7 16mm', 16, 23.5, 15.6, 6000],
  ['Canon S110-S120', 5.2, 7.6, 5.7, 4000],
  ['Canon ELPH 520HS', 4, 6.17, 4.55, 3648],
  ['Canon ELPH 330HS', 4.3, 6.17, 4.55, 3648],
  ['Canon ELPH 115-130 IS', 5, 6.17, 4.55, 4608],
  ['Canon A2300-A2400', 5, 6.17, 4.55, 4608],
  ['NX1000', 20, 23.5, 15.7, 5472],
  ['FIREFLY 6S', 3, 6.2372, 4.7058, 4000],
  ['Sony A6000', 20, 23.5, 15.6, 6000],
  ['Sony A7R', 28, 35.9, 24, 7360],
  ['Parrot Sequoia Monochrome', 3.98, 4.8, 3.6, 1280],
  ['Parrot Sequoia RGB', 4.88, 6.17, 4.63, 4608],
  ['Canon S120', 5.2, 7.6, 5.7, 4000],
  ['WX 500', 4.1, 6.17, 4.55, 4896],
  ['RedEdge', 5.5, 4.8, 3.6, 1280],
  ['FLIR Vue 336 6.8mm', 6.8, 5.712, 4.352, 336],
  ['FLIR Vue 336 9mm', 9, 5.712, 4.352, 336],
  ['FLIR Vue 336 13mm', 13, 5.712, 4.352, 336],
  ['FLIR Vue 640 9mm', 9, 10.88, 8.704, 640],
  ['FLIR Vue 640 13mm', 13, 10.88, 8.704, 640],
  ['FLIR Vue 640 19mm', 19, 10.88, 8.704, 640],
  ['GoPro Hero 4 Black Wide', 2.46, 6.17, 4.56, 4000],
  ['AeroHawk 8MP', 3.039, 3.674, 2.76, 3280],
]

/** The cameras, by name. */
export const CAMERAS: ReadonlyMap<string, Camera> = new Map(ROWS.map(([name, focal, sensorWidth, sensorHeight, pixels]) => (
  [name, { focal, sensorWidth, sensorHeight, pixels }]
)))
