// What the 3D map shows, and how it is drawn.
import type { LatLon } from '@flight-deck/ui-map'
import { localOf } from './ground'
import type { Origin } from './loader'
import { type Camera, type Matrix, type Turned, type Vector, multiply, perspective, placed, seen, view } from './matrix'
import type { Painter } from './painter'
import type { High } from './route'

/** What is shown. */
export interface Scene {
  /** What is looked at, and how high it is (m above the sea; null: the ground). */
  target: LatLon & { alt: number | null }
  /** The vehicle, if it is known where. */
  vehicle: (High & Turned) | null
  /** The way it flew. */
  flown: readonly High[]
  /** The mission. */
  mission: readonly High[]
}

/** A number of the mission's, on the picture. */
export interface Label {
  /** The number. */
  number: number
  /** How far right (px). */
  x: number
  /** How far down (px). */
  y: number
}

/** The colours of the way flown, of the mission, and of what joins its places to the ground. */
const COLOURS = { flown: [0.95, 0.45, 0], mission: [0, 0.45, 0.85], post: [0.3, 0.3, 0.35] } as const

/** How large the vehicle is, of how far away the camera is. */
const VEHICLE_SIZE = 0.05

/**
 * Where a place of the scene is.
 *
 * @param origin the middle of the ground
 * @param place the place
 * @returns east, north and up (m)
 */
function at(origin: Origin, place: High): Vector {
  return localOf(origin, place, place.alt - origin.base)
}

/**
 * What draws a scene.
 *
 * @param scene the scene
 * @param origin the middle of the ground
 * @param camera how it is looked at
 * @param aspect how much wider than high the picture is
 * @returns the matrix
 */
export function matrixOf(scene: Scene, origin: Origin, camera: Camera, aspect: number): Matrix {
  const target = at(origin, { ...scene.target, alt: scene.target.alt ?? origin.base })

  return multiply(perspective(aspect, camera.distance / 50, camera.distance * 50), view(target, camera))
}

/**
 * Where a vehicle is drawn: on the ground, not in it.
 *
 * @param place where it is
 * @param size how large it is drawn
 * @returns the place
 */
function lifted(place: Vector, size: number): Vector {
  return [place[0], place[1], place[2] + size * 0.2]
}

/** How a scene is drawn. */
export interface Drawing {
  /** The middle of the ground. */
  origin: Origin
  /** What draws it. */
  matrix: Matrix
  /** From how far (m). */
  distance: number
}

/**
 * Draws a scene.
 *
 * @param painter what draws
 * @param scene the scene
 * @param drawing how
 */
export function paint(
  painter: Pick<Painter, 'paintGround' | 'paintLine' | 'paintVehicle'>, scene: Scene, drawing: Drawing,
): void {
  const { origin, matrix, distance } = drawing
  const line = (points: readonly High[], colour: Vector): void => {
    painter.paintLine(matrix, { points: points.map(point => at(origin, point)), colour })
  }
  const size = distance * VEHICLE_SIZE
  painter.paintGround(matrix)
  line(scene.flown, COLOURS.flown)
  line(scene.mission, COLOURS.mission)
  scene.mission.forEach(point => line([{ ...point, alt: origin.base }, point], COLOURS.post))

  if (scene.vehicle !== null) {
    painter.paintVehicle(multiply(matrix, placed(lifted(at(origin, scene.vehicle), size), scene.vehicle, size)))
  }
}

/**
 * Where the mission's numbers are on the picture.
 *
 * @param scene the scene
 * @param drawing how it is drawn
 * @param size the picture's size
 * @param size.width its width (px)
 * @param size.height its height (px)
 * @returns those that are on it
 */
export function labelsOf(scene: Scene, drawing: Drawing, size: { width: number, height: number }): Label[] {
  return scene.mission.flatMap((place, i) => {
    const [x, y, depth] = seen(drawing.matrix, at(drawing.origin, place))
    const there = depth > 0 && Math.max(Math.abs(x), Math.abs(y)) < 1

    return there ? [{ number: i + 1, x: (x + 1) / 2 * size.width, y: (1 - y) / 2 * size.height }] : []
  })
}
