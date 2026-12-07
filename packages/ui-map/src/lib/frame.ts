// The vehicle's marker from the frame path (docs/ELECTRON-UI.md, "Telemetry: two paths"): the app gives the map source a
// function that reads the vehicle's latest place, and the overlay moves and turns the marker to it in its requestAnimationFrame
// loop, past Vue. Whether the marker is there, and stale, is still the reactive `vehicle`'s.
import type { Point } from './geo'

/** The vehicle's place of one frame. */
export interface MapFrame {
  /** One more for every new frame: a frame already drawn is not drawn again. */
  seq: number
  /** Latitude, degrees. */
  lat: number
  /** Longitude, degrees. */
  lon: number
  /** Where the nose points (degrees clockwise from north), when known. */
  heading?: number | undefined
}

/**
 * Turns the vehicle's marker.
 *
 * @param root the overlay's SVG
 * @param degrees how far, from up
 */
function turnVehicle(root: ParentNode, degrees: number): void {
  root.querySelector('[data-map="vehicle-heading"]')?.setAttribute('transform', `rotate(${degrees})`)
}

/**
 * Moves the vehicle's marker to a point of the map, turned to a heading.
 *
 * @param root the overlay's SVG
 * @param at where the vehicle is on the map
 * @param heading where its nose points, when known
 * @param bearing which way is up on the map
 */
export function drawVehicleFrame(root: ParentNode, at: Point, heading: number | undefined, bearing: number): void {
  root.querySelector('[data-map="vehicle"]')?.setAttribute('transform', `translate(${at.x} ${at.y})`)

  if (heading !== undefined) {
    turnVehicle(root, heading - bearing)
  }
}
