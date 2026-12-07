// What a GPS says (NMEA 0183), said and understood; and where a vehicle is, as ATAK wants it (Cursor on Target).
import {
  type CotSetup, NMEA_SENTENCES, type NmeaSentence, type NmeaSetup, type PositionState, type VehicleState,
} from '@flight-deck/contract'

/** A place. */
interface Place {
  /** Its latitude (°). */
  lat: number
  /** Its longitude (°). */
  lon: number
}

/** Knots in a metre per second. */
const KNOTS = 1.943844

/**
 * A sentence, with its checksum.
 *
 * @param body what is said
 * @returns the sentence
 */
export function sentence(body: string): string {
  const sum = [...body].reduce((x, c) => x ^ c.charCodeAt(0), 0)

  return `$${body}*${sum.toString(16).toUpperCase().padStart(2, '0')}\r\n`
}

/**
 * An angle as a GPS says it.
 *
 * @param angle the angle (°)
 * @param digits how many digits the degrees have
 * @param letters what the angle is called over and under zero
 * @returns degrees and minutes, and the letter
 */
function angleText(angle: number, digits: number, letters: string): string {
  const tiny = Math.round(Math.abs(angle) * 60 * 1e5)
  const [degrees, minutes] = [Math.floor(tiny / 6e6), tiny % 6e6 / 1e5]

  return `${String(degrees).padStart(digits, '0')}${minutes.toFixed(5).padStart(8, '0')},${letters[angle < 0 ? 1 : 0]}`
}

/** What is said of a GPS that does not say it itself. */
const USUAL = { satellites: 10, hdop: 1, geoid: 0 }

/**
 * What the vehicle's GPS says, with what is usual for what it does not say.
 *
 * @param state the vehicle's state
 * @returns the GPS
 */
function gpsOf(state: VehicleState): typeof USUAL {
  const known = Object.entries(state.gps ?? {}).filter(([, value]) => value !== null)

  return { ...USUAL, ...Object.fromEntries(known) }
}

/**
 * How high a vehicle is over the ellipsoid, as Cursor on Target says it. Where the geoid is not known it is the height over the
 * sea, off by an amount that is not known (9999999).
 *
 * @param state the vehicle's state
 * @returns the attributes
 */
function heightOf(state: VehicleState): string {
  const height = state.position!.altMsl + gpsOf(state).geoid

  return `hae="${height.toFixed(1)}" ce="10" le="${typeof state.gps?.geoid === 'number' ? 10 : 9_999_999}"`
}

/** What a sentence is made of. */
interface Said {
  /** The vehicle. */
  state: VehicleState
  /** Where it is. */
  position: PositionState
  /** Where, as said. */
  place: string
  /** The time, and the day. */
  time: string
  day: string
  /** Which way it goes (°), and how fast (m/s). */
  course: number
  speed: number
}

/**
 * The time of day, as a GPS says it.
 *
 * @param now the time
 * @returns the text
 */
function timeText(now: Date): string {
  const iso = now.toISOString()

  return `${iso.slice(11, 19).replaceAll(':', '')}.${iso.slice(20, 22)}`
}

/**
 * Where something is, as a GPS says it.
 *
 * @param at the place
 * @returns the text
 */
function placeText(at: Place): string {
  return `${angleText(at.lat, 2, 'NS')},${angleText(at.lon, 3, 'EW')}`
}

/** Each sentence. */
const SENTENCES: Readonly<Record<NmeaSentence, (said: Said) => string>> = {
  GGA: ({ state, position, place, time }) => {
    const { satellites, hdop, geoid } = gpsOf(state)

    return `GPGGA,${time},${place},1,${satellites},${hdop.toFixed(1)},${position.altMsl.toFixed(2)},M,${geoid.toFixed(1)},M,,`
  },
  RMC: ({ place, time, day, course, speed }) => (
    `GPRMC,${time},A,${place},${(speed * KNOTS).toFixed(2)},${course.toFixed(1)},${day},,`),
  GLL: ({ place, time }) => `GPGLL,${place},${time},A,A`,
  HDG: ({ state }) => (state.attitude === null ? '' : `GPHDG,${state.attitude.yaw.toFixed(1)},0,E,0,E`),
  VTG: ({ course, speed }) => (
    `GPVTG,${course.toFixed(1)},T,,M,${(speed * KNOTS).toFixed(2)},N,${(speed * 3.6).toFixed(2)},K`),
  // (Mission Planner's own: home, and the attitude)
  HOM: ({ state, time }) => (state.home === null ? '' : `GPHOM,${time},${placeText(state.home)},${state.home.alt.toFixed(2)},M,`),
  RPY: ({ state: { attitude } }) => (
    attitude === null ? '' : `GPRPY,${[attitude.roll, attitude.pitch, attitude.yaw].map(angle => angle.toFixed(5)).join(',')},`),
}

/** The sentences that are said when no others are chosen. */
export const NMEA: NmeaSetup = { sentences: ['GGA', 'RMC'], hz: 5 }

/**
 * Where a vehicle is, as a GPS says it.
 *
 * @param state the vehicle
 * @param now the time
 * @param setup what is said
 * @param setup.sentences the sentences
 * @returns the sentences ('' when it isn't known)
 */
export function nmeaOf(state: VehicleState, now: Date, { sentences } = NMEA): string {
  const { position } = state
  if (position === null) {
    return ''
  }
  const iso = now.toISOString()
  const said: Said = {
    state, position, place: placeText(position), time: timeText(now),
    day: `${iso.slice(8, 10)}${iso.slice(5, 7)}${iso.slice(2, 4)}`,
    speed: Math.hypot(position.vn, position.ve), course: (Math.atan2(position.ve, position.vn) * 180 / Math.PI + 360) % 360,
  }

  return sentences.map(name => SENTENCES[name](said)).filter(body => body !== '').map(sentence).join('')
}

/**
 * What is said as a GPS, made sound.
 *
 * @param setup what is asked for
 * @returns the same, with nothing that can't be
 */
export function nmeaSetup(setup: NmeaSetup): NmeaSetup {
  return {
    sentences: NMEA_SENTENCES.filter(name => setup.sentences.includes(name)),
    hz: Math.min(20, Math.max(0.1, setup.hz || NMEA.hz)),
  }
}

/** How a vehicle is said when nothing else is asked for. */
export const COT: CotSetup = { callsign: '', type: 'a-f-A-M-H-Q', seconds: 1 }

/** The types there can be. */
const COT_TYPE = /^[a-z](?:-[A-Za-z\d]+)+$/u

/** How long what is said holds (ms), at least. */
const HOLDS_MS = 10_000

/**
 * How a vehicle is said, as it can be.
 *
 * @param setup as it is asked for
 * @returns as it is
 */
export function cotSetup(setup: CotSetup): CotSetup {
  return {
    callsign: setup.callsign.trim(), type: COT_TYPE.test(setup.type) ? setup.type : COT.type,
    seconds: Math.min(60, Math.max(0.2, setup.seconds || 1)),
  }
}

/**
 * A text in XML.
 *
 * @param text the text
 * @returns it, its signs written out
 */
function escaped(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
}

/**
 * Where a vehicle is, as ATAK wants it.
 *
 * @param state the vehicle
 * @param system its number
 * @param now the time
 * @param setup how it is said
 * @returns the XML, or none while it is not known
 */
export function cotOf(state: VehicleState, system: number, now: Date, setup = COT): string {
  const { position } = state
  if (position === null) {
    return ''
  }
  const callsign = setup.callsign === '' ? `UAV-${system}` : escaped(setup.callsign)
  const holds = Math.max(HOLDS_MS, setup.seconds * 3000)
  const [time, stale] = [now, new Date(now.getTime() + holds)].map(one => one.toISOString())
  const speed = Math.hypot(position.vn, position.ve).toFixed(2)

  return `<?xml version="1.0" encoding="UTF-8"?><event version="2.0" uid="FlightDeck-${system}" type="${setup.type}" how="m-g" `
    + `time="${time}" start="${time}" stale="${stale}"><point lat="${position.lat.toFixed(7)}" lon="${position.lon.toFixed(7)}" `
    + `${heightOf(state)}/><detail><contact callsign="${callsign}"/>`
    + `<track course="${Number(position.heading).toFixed(1)}" speed="${speed}"/></detail></event>`
}

/**
 * An angle a GPS says.
 *
 * @param text its degrees and minutes
 * @param letter its letter
 * @returns the angle (°)
 */
function angleOf(text: string, letter: string): number {
  const value = Number(text)
  const degrees = Math.floor(value / 100)

  return (degrees + (value - degrees * 100) / 60) * ('SW'.includes(letter) ? -1 : 1)
}

/** A GGA: where a GPS is. */
const GGA = /^\$G[A-Z]GGA,[^*]*\*[\dA-F]{2}$/u

/** What a GGA says: latitude, longitude, and how good the fix is. */
const FIX = /^\w+,[^,]*,(?<lat>[\d.]+),(?<ns>[NS]),(?<lon>[\d.]+),(?<ew>[EW]),[1-9]/u

/**
 * Where a GGA says a GPS is.
 *
 * @param body what it says
 * @returns the place, or null when it doesn't know
 */
function fixOf(body: string): Place | null {
  const fix = FIX.exec(body)?.groups

  return fix === undefined ? null : { lat: angleOf(fix.lat!, fix.ns!), lon: angleOf(fix.lon!, fix.ew!) }
}

/**
 * Where a GPS says it is.
 *
 * @param line what it says
 * @returns the place; null when it doesn't know; undefined when it says something else, or it was garbled
 */
export function placeOfLine(line: string): Place | null | undefined {
  const text = line.trim().toUpperCase()
  const body = text.slice(1, -3)

  return GGA.test(text) && sentence(body).trim() === text ? fixOf(body) : undefined
}

/**
 * How high a GPS says it is.
 *
 * @param line what it says: a place (placeOfLine)
 * @returns metres above the ellipsoid, or null when it doesn't say
 */
export function heightOfLine(line: string): number | null {
  const fields = line.trim().split(',')
  const [alt, separation] = [fields[9], fields[11]].map(text => (text ? Number(text) : Number.NaN))
  const height = alt! + separation!

  return Number.isFinite(height) ? height : null
}
