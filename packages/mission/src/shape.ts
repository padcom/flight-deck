// What is read of the files of shapes.
import type { Position } from './geometry'

/** A shape of a file. */
export interface Shape {
  /** Whether it goes round something. */
  closed: boolean
  /** Its points. */
  points: ShapePoint[]
  /** Whether it is no shape, but all the single points of the file. */
  loose?: boolean
  /** Whether its heights are above the sea. */
  absolute?: boolean
  /** What it is called, when the file says. */
  name?: string
  /** Where an airspace begins (m), when the file says. */
  floor?: number
  /** Whether that is above the sea, and not the ground. */
  sea?: boolean
}

/** A point of a shape. */
export interface ShapePoint extends Position {
  /** Its height (m), when the file gives one that is not 0. */
  alt?: number
}
