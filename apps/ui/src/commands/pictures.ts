// The commands of the pictures a flight took: choosing them, finding where they were taken, and saving copies that say so.
import type { ControlOutcome, LogPlace } from '@flight-deck/contract'
import type { Command } from '@flight-deck/commands'
import type { Folder } from '../files'
import { PictureError, withPlace } from '../pictures/exif'
import type { FlightContext } from './context'
import { given, toolCommand } from './tools'

const opened = given(ctx => ctx.tools.logs.log.value !== null, 'logs.reason.none')
const chosen = given(ctx => ctx.tools.pictures.pictures.value.length > 0, 'pictures.reason.none')
const way = given(ctx => ctx.tools.pictures.way.value !== '', 'pictures.reason.noWay')
const found = given(ctx => ctx.tools.pictures.places.value?.some(place => place !== null) ?? false, 'pictures.reason.notFound')
const idle = given(ctx => ctx.tools.pictures.saving.value === null, 'pictures.reason.saving')

/** A picture and where it was taken. */
interface Placed { file: File, place: LogPlace }

/**
 * Chooses pictures.
 *
 * @param ctx the context
 * @returns done
 */
async function choose(ctx: FlightContext): Promise<ControlOutcome> {
  const files = await ctx.files.openMany('.jpg,.jpeg')
  if (files.length > 0) {
    await ctx.tools.pictures.choose(files)
  }

  return { ok: true }
}

/**
 * Finds where they were taken.
 *
 * @param ctx the context
 * @returns how it went
 */
async function find(ctx: FlightContext): Promise<ControlOutcome> {
  const { pictures } = ctx.tools
  const shots = await pictures.find()

  return shots === null
    ? { ok: true }
    : { ok: false, reasonKey: 'pictures.reason.count', reasonParams: { shots, pictures: pictures.pictures.value.length } }
}

/**
 * Saves a copy of a picture that says where it was taken.
 *
 * @param folder where to
 * @param one the picture
 * @returns whether it could
 */
async function copy(folder: Folder, one: Placed): Promise<boolean> {
  try {
    const data = withPlace(new Uint8Array(await one.file.arrayBuffer()), one.place)
    await folder.save(one.file.name, data)

    return true
  } catch (error) {
    if (error instanceof PictureError) {
      return false
    }
    throw error
  }
}

/**
 * The places as a table for other programs.
 *
 * @param all the pictures
 * @returns the table (CSV)
 */
function tableOf(all: readonly Placed[]): Uint8Array {
  const rows = all.map(({ file, place: { lat, lon, alt, attitude } }) => [
    `"${file.name.replaceAll('"', '""')}"`,
    lat.toFixed(8),
    lon.toFixed(8),
    alt.toFixed(3),
    ...attitude === null ? ['', '', ''] : [attitude.yaw, attitude.pitch, attitude.roll].map(angle => angle.toFixed(2)),
  ].join(','))

  return new TextEncoder().encode(`${['name,latitude,longitude,altitude,yaw,pitch,roll', ...rows].join('\n')}\n`)
}

/**
 * The places of the pictures, for Google Earth.
 *
 * @param all the pictures
 * @returns the file
 */
function kmlOf(all: readonly Placed[]): Uint8Array {
  const plain = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  const marks = all.map(({ file, place: { lat, lon, alt } }) => (
    `<Placemark><name>${plain(file.name)}</name><Point><altitudeMode>absolute</altitudeMode>`
    + `<coordinates>${lon.toFixed(8)},${lat.toFixed(8)},${alt.toFixed(3)}</coordinates></Point></Placemark>`
  ))

  return new TextEncoder().encode([
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>',
    ...marks,
    '</Document></kml>',
  ].join('\n'))
}

/**
 * The pictures whose places are known.
 *
 * @param ctx the context
 * @returns them
 */
function placed(ctx: FlightContext): Placed[] {
  const { pictures, places } = ctx.tools.pictures

  return pictures.value.flatMap(({ file }, i) => {
    const place = places.value?.[i] ?? null

    return place === null ? [] : [{ file, place }]
  })
}

/**
 * Shows where the pictures were taken on the map, as a layer.
 *
 * @param ctx the context
 * @returns how it went
 */
async function show(ctx: FlightContext): Promise<ControlOutcome> {
  const points = placed(ctx).map(({ place: { lat, lon } }) => ({ lat, lon }))
  const name = ctx.say('pictures.layer')
  const others = ctx.layers.value.filter(layer => layer.name !== name)
  ctx.layers.value = [...others, { name, noFly: false, shapes: [{ closed: false, loose: true, points }] }]
  await ctx.go('plan')
  ctx.tools.ground.show(points)

  return { ok: true }
}

/**
 * Saves copies of the pictures, and the table.
 *
 * @param ctx the context
 * @param folder where to
 */
async function copyAll(ctx: FlightContext, folder: Folder): Promise<void> {
  const { pictures: { pictures, saving } } = ctx.tools
  const all = placed(ctx)
  const done: Placed[] = []

  for (const [i, one] of all.entries()) {
    saving.value = i

    // eslint-disable-next-line no-await-in-loop -- one at a time: they are large
    if (await copy(folder, one)) {
      done.push(one)
    }
  }
  await folder.save('pictures.csv', tableOf(done))
  await folder.save('pictures.kml', kmlOf(done))
  const left = pictures.value.length - done.length
  ctx.toasts.push({
    id: 'pictures-saved', severity: left === 0 ? 'success' : 'warning',
    text: ctx.say('pictures.saved', { count: done.length, left }),
  })
}

/**
 * Saves copies of the pictures.
 *
 * @param ctx the context
 * @returns how it went
 */
async function save(ctx: FlightContext): Promise<ControlOutcome> {
  const { saving } = ctx.tools.pictures
  const folder = await ctx.files.folder()
  if (folder === null) {
    return { ok: true }
  }

  try {
    await copyAll(ctx, folder)

    return { ok: true }
  } catch (error) {
    // A disk that is full, or a picture that is gone.
    return { ok: false, reasonKey: 'logs.reason.failed', reasonParams: { why: String(error) } }
  } finally {
    saving.value = null
  }
}

/**
 * The commands.
 *
 * @returns them
 */
export function pictureCommands(): Command<FlightContext>[] {
  return [
    toolCommand('pictures.choose', [opened, idle], choose),
    toolCommand('pictures.find', [opened, chosen, way, idle], find),
    toolCommand('pictures.show', [opened, chosen, found], show),
    toolCommand('pictures.save', [opened, chosen, found, idle], save),
  ]
}
