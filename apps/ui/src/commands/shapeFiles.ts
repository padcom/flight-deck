// Files of shapes the user chooses.
import { type Position, type Shape, ShapeFileError, parseShapes } from '@flight-deck/mission'
import { unzipped } from '../kmz'
import { type FlightContext, report } from './context'

/** The files. */
const ACCEPT = '.kml,.kmz,.gpx,.json,.geojson,.dxf,.poly,.shp,.prj,.zip,.txt,.air,.openair'

/** A file that is read. */
interface Chosen {
  /** Its name. */
  name: string
  /** What it holds. */
  data: Uint8Array
}

/** The shapes of a file. */
export interface FileShapes {
  /** The file's name. */
  name: string
  /** The shapes (none: no file was chosen, or it has none). */
  shapes: Shape[]
}

/**
 * The files the user chooses: one, or a shapefile and its `.prj`.
 *
 * @param ctx the context
 * @returns the files
 */
async function chosenFiles(ctx: FlightContext): Promise<Chosen[]> {
  const files = await ctx.files.openMany(ACCEPT)
  const all = await Promise.all(files.map(async file => unzipped({
    name: file.name, data: new Uint8Array(await file.arrayBuffer()),
  })))

  return all.flat()
}

/**
 * The shapes of files.
 *
 * @param files the files: one, and perhaps its `.prj`
 * @param near a place they are near, when one is known
 * @returns the shapes
 */
function read(files: readonly Chosen[], near: Position | null): Shape[] {
  const isPrj = ({ name }: Chosen): boolean => name.toLowerCase().endsWith('.prj')
  const prj = files.find(isPrj)
  const text = prj && new TextDecoder().decode(prj.data)

  return files.filter(file => !isPrj(file)).flatMap(({ name, data }) => parseShapes(name, data, text, near))
}

/**
 * A place the files are near.
 *
 * @param ctx the context
 * @returns home or the vehicle, as far as they are known
 */
function nearOf(ctx: FlightContext): Position | null {
  const { position, home } = ctx.vehicle.state.value

  return ctx.plan.home.value ?? home ?? position
}

/**
 * The shapes of a file the user chooses; what is wrong with the file is said.
 *
 * @param ctx the context
 * @returns the shapes
 */
export async function shapesOfFile(ctx: FlightContext): Promise<FileShapes> {
  const files = await chosenFiles(ctx)
  try {
    const shapes = read(files, nearOf(ctx))

    return { name: files.map(({ name }) => name).join(', '), shapes }
  } catch (error) {
    if (!(error instanceof ShapeFileError)) {
      throw error
    }
    report(ctx, { ok: false, reasonKey: 'plan.reason.noShapes' })

    return { name: '', shapes: [] }
  }
}
