// QGroundControl's plan files: the mission, the fences and the rally points in one JSON.
import { type Areas, type Fence, NO_AREAS } from './areas'
import type { Position } from './geometry'
import type { PlanItem } from './model'
import { type BareItem, type Placed, placeFields, usualFrame } from './wire'

/** A plan. */
export interface PlanFile {
  /** The mission. */
  items: BareItem[]
  /** The fences and the rally points. */
  areas: Areas
  /** Home, when the file says. */
  home: Placed | null
  /** How many of its items are patterns this cannot take. */
  skipped: number
}

/** A file that is no plan. */
export class PlanFileError extends Error {}

/** MAV_CMD_DO_JUMP. */
const JUMP = 177

/** An item of the file. */
interface FileItem {
  type?: string
  command?: number
  frame?: number
  params?: (number | null)[]
  autoContinue?: boolean
  doJumpId?: number
  TransectStyleComplexItem?: { Items?: FileItem[] }
}

/** The file. */
interface FileShape {
  fileType?: string
  mission?: { items?: FileItem[], plannedHomePosition?: number[] }
  geoFence?: {
    circles?: { circle: { center: number[], radius: number }, inclusion: boolean }[]
    polygons?: { polygon: number[][], inclusion: boolean }[]
    breachReturn?: number[]
  }
  rallyPoints?: { points?: number[][] }
}

/**
 * A pair of numbers as a place.
 *
 * @param pair the latitude and the longitude
 * @returns the place
 */
function placeOf(pair: readonly number[]): Position {
  return { lat: Number(pair[0]), lon: Number(pair[1]) }
}

/**
 * An item, from the file's.
 *
 * @param item the file's
 * @returns the item
 */
function itemOf(item: FileItem): BareItem {
  const [p1, p2, p3, p4] = Array.from({ length: 4 }, (_, i) => item.params?.[i] ?? null) as [number, number, number, number]
  const [lat, lon, alt] = Array.from({ length: 3 }, (_, i) => Number(item.params?.[4 + i]))
  const command = Number(item.command)

  return {
    command, frame: usualFrame(Number(item.frame)), p1, p2, p3, p4, autocontinue: item.autoContinue !== false,
    ...placeFields(command, { lat: lat!, lon: lon!, alt: alt! }),
  }
}

/**
 * The plain items of one of the file's: a survey's are within it.
 *
 * @param item the file's item
 * @returns the plain ones
 */
function plainItems(item: FileItem): FileItem[] {
  return item.type === 'ComplexItem' ? item.TransectStyleComplexItem?.Items ?? [] : [item]
}

/**
 * The items of a file; a jump goes to the number of an item, which the file names in its own way.
 *
 * @param all the file's items
 * @returns the items
 */
function itemsOf(all: readonly FileItem[]): BareItem[] {
  const items = all.flatMap(plainItems)

  return items.map(itemOf).map(item => {
    const to = items.findIndex(({ doJumpId }) => doJumpId === item.p1)

    return item.command === JUMP && to >= 0 ? { ...item, p1: to + 1 } : item
  })
}

/**
 * The fences and rally points of a file.
 *
 * @param file the file
 * @returns them
 */
function areasOf(file: FileShape): Areas {
  const { circles, polygons, breachReturn } = { circles: [], polygons: [], breachReturn: null, ...file.geoFence }
  const kind = (inclusion: boolean): Fence['kind'] => (inclusion ? 'inclusion' : 'exclusion')

  return {
    ...NO_AREAS,
    fences: [
      ...polygons.map(({ polygon, inclusion }): Fence => (
        { shape: 'polygon', kind: kind(inclusion), points: polygon.map(placeOf) }
      )),
      ...circles.map(({ circle, inclusion }): Fence => (
        { shape: 'circle', kind: kind(inclusion), centre: placeOf(circle.center), radius: circle.radius }
      )),
    ],
    returnPoint: breachReturn && placeOf(breachReturn),
    rally: (file.rallyPoints?.points ?? []).map(point => ({ ...placeOf(point), alt: Number(point[2]) })),
  }
}

/**
 * What a text is as JSON.
 *
 * @param text the text
 * @returns the file
 */
function fileOf(text: string): FileShape {
  try {
    return Object(JSON.parse(text)) as FileShape
  } catch {
    throw new PlanFileError('not JSON')
  }
}

/**
 * Reads a plan file.
 *
 * @param text the file
 * @returns the plan
 */
export function parsePlan(text: string): PlanFile {
  const file = fileOf(text)
  const { items: all, plannedHomePosition: at } = { items: [], ...file.mission }
  if (file.fileType !== 'Plan') {
    throw new PlanFileError('no plan')
  }
  const skipped = all.filter(item => plainItems(item).length === 0).length

  return { items: itemsOf(all), areas: areasOf(file), home: at ? { ...placeOf(at), alt: Number(at[2]) } : null, skipped }
}

/**
 * The mission, the fences and the rally points as a plan file.
 *
 * @param items the mission
 * @param areas the fences and the rally points
 * @param home home, or null when it is not known
 * @returns the text
 */
export function formatPlan(items: readonly PlanItem[], areas: Areas, home: Placed | null): string {
  const at = home ?? { lat: 0, lon: 0, alt: 0 }
  const circles = areas.fences.filter(fence => fence.shape === 'circle')
  const polygons = areas.fences.filter(fence => fence.shape === 'polygon')
  const pair = ({ lat, lon }: Position): number[] => [lat, lon]
  const file = {
    fileType: 'Plan', groundStation: 'Flight Deck', version: 1,
    mission: {
      version: 2, firmwareType: 3, vehicleType: 2, cruiseSpeed: 15, hoverSpeed: 5, globalPlanAltitudeMode: 0,
      plannedHomePosition: [at.lat, at.lon, at.alt],
      items: items.map(({ command, frame, p1, p2, p3, p4, lat, lon, alt, autocontinue }, i) => ({
        type: 'SimpleItem', command, frame, autoContinue: autocontinue, doJumpId: i + 1,
        params: [p1, p2, p3, p4, Number(lat), Number(lon), Number(alt)],
      })),
    },
    geoFence: {
      version: 2,
      circles: circles.map(one => ({
        version: 1, inclusion: one.kind === 'inclusion', circle: { center: pair(one.centre), radius: one.radius },
      })),
      polygons: polygons.map(one => ({ version: 1, inclusion: one.kind === 'inclusion', polygon: one.points.map(pair) })),
      ...areas.returnPoint ? { breachReturn: pair(areas.returnPoint) } : {},
    },
    rallyPoints: { version: 2, points: areas.rally.map(point => [point.lat, point.lon, point.alt]) },
  }

  return `${JSON.stringify(file, null, 2)}\n`
}
