// The values a cell of the Quick view can show, in groups: Mission Planner's, by what a pilot calls them. Each has a message
// (`flight.field.<id>`, with its unit); the numbered ones (the radio's channels, the outputs) share one.
import type { VehicleState } from '@flight-deck/contract'
import { formatNumber } from '@flight-deck/ui-instruments'
import { homeOf, metresBetween } from './model'

/** How a value is shown: with so many decimals, or as minutes and seconds. */
type Format = number | 'time'

/** A value that can be shown. */
export interface QuickField {
  /** Its name: what a layout keeps. */
  id: string
  /** The group it is listed in (`flight.fieldGroup.<group>`). */
  group: string
  /** The message that names it. */
  labelKey: string
  /** Which of its kind it is (a channel), for the message. */
  number?: number
  /** How it is shown. */
  format: Format
  /** Reads it from the vehicle's state. */
  read(s: VehicleState): number | null | undefined
}

/** What a value is read from. */
type Read = QuickField['read']

/** A row of the table below: its name, how it is shown, and how it is read (none: the value of that name). */
type Row = [id: string, format: Format, read?: Read | undefined]

const RAD = Math.PI / 180

/**
 * The distance to home.
 *
 * @param s the vehicle's state
 * @returns metres, or undefined when it or home is unknown
 */
function homeDistance(s: VehicleState): number | undefined {
  const home = homeOf(s)

  return home === null || s.position === null ? undefined : metresBetween(s.position, home)
}

/**
 * The bearing to home.
 *
 * @param s the vehicle's state
 * @returns degrees, or undefined when it or home is unknown
 */
function homeBearing(s: VehicleState): number | undefined {
  const home = homeOf(s)
  if (home === null || s.position === null) {
    return undefined
  }
  const { lat, lon } = s.position
  const [a, b, d] = [lat * RAD, home.lat * RAD, (home.lon - lon) * RAD]
  const bearing = Math.atan2(Math.sin(d) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d))

  return (bearing / RAD + 360) % 360
}

/**
 * The power taken from the battery.
 *
 * @param s the vehicle's state
 * @returns watts, or undefined when unknown
 */
function power(s: VehicleState): number | undefined {
  const { voltage, current } = s.battery ?? { voltage: 0, current: null }

  return current === null ? undefined : voltage * current
}

/**
 * Rows of numbered values.
 *
 * @param name the name
 * @param count how many
 * @param read reads one, by its number from 0 (none: the value of that name)
 * @returns the rows
 */
function numbered(name: string, count: number, read?: (s: VehicleState, i: number) => number | undefined): Row[] {
  return Array.from({ length: count }, (_, i) => [`${name}${i + 1}`, 0, read && (s => read(s, i))])
}

/**
 * Rows of values that are read by their name alone, shown the same way.
 *
 * @param format how
 * @param ids their names
 * @returns the rows
 */
function plain(format: Format, ...ids: string[]): Row[] {
  return ids.map(id => [id, format])
}

/** The values by group. */
const GROUPS: Readonly<Record<string, readonly Row[]>> = {
  position: [
    ['altitude', 2, s => s.position?.altRel],
    ['altitudeMsl', 2, s => s.position?.altMsl],
    ...plain(2, 'terrainAlt', 'groundAlt', 'rangefinder'),
    ['toHome', 1, homeDistance],
    ['homeBearing', 0, homeBearing],
    ['latitude', 7, s => s.position?.lat],
    ['longitude', 7, s => s.position?.lon],
  ],
  speed: [
    ['groundspeed', 2, s => s.hud?.groundspeed],
    ['airspeed', 2, s => s.hud?.airspeed],
    ['climb', 2, s => s.hud?.climb],
    ['velocityNorth', 2, s => s.position?.vn],
    ['velocityEast', 2, s => s.position?.ve],
    ['velocityDown', 2, s => s.position?.vd],
    ['throttle', 0, s => s.hud?.throttle],
    ['timeInAir', 'time'],
  ],
  attitude: [
    ['yaw', 1, s => s.attitude?.yaw],
    ['roll', 1, s => s.attitude?.roll],
    ['pitch', 1, s => s.attitude?.pitch],
    ['heading', 0, s => s.hud?.heading],
    ['rollSpeed', 1, s => s.attitude?.rollSpeed],
    ['pitchSpeed', 1, s => s.attitude?.pitchSpeed],
    ['yawSpeed', 1, s => s.attitude?.yawSpeed],
  ],
  battery: [
    ['voltage', 2, s => s.battery?.voltage],
    ['current', 2, s => s.battery?.current],
    ['battery', 0, s => s.battery?.remaining],
    ['power', 0, power],
    ['consumed', 0],
    ['batteryTime', 'time'],
    ['batteryTemp', 1],
    ['battery2Voltage', 2],
    ['battery2Current', 2],
    ...plain(0, 'battery2Remaining', 'battery2Consumed'),
  ],
  gps: [
    ['satellites', 0, s => s.gps?.satellites],
    ['hdop', 2, s => s.gps?.hdop],
    ['vdop', 2],
    ['gpsFix', 0, s => s.gps?.fix],
    ...plain(2, 'gpsAlt', 'gpsSpeed', 'gpsAccuracy', 'gpsAltAccuracy'),
    ['gpsCourse', 0],
    ...plain(0, 'gps2Satellites', 'gps2Fix'),
    ['gps2Hdop', 2],
  ],
  mission: [
    ['wpDist', 0],
    ['wpNumber', 0],
    ...plain(0, 'wpBearing', 'navBearing'),
    ...plain(1, 'altError', 'xtrackError', 'navRoll', 'navPitch'),
  ],
  environment: [['windSpeed', 1], ['windDirection', 0], ['pressure', 1], ['baroTemp', 1]],
  health: [
    ...plain(1, 'vibeX', 'vibeY', 'vibeZ'),
    ...plain(0, 'clip1', 'clip2', 'clip3'),
    ...plain(2, 'ekfVelocity', 'ekfHorizontal', 'ekfVertical', 'ekfCompass', 'ekfTerrain'),
    ['load', 1],
    ['dropRate', 2],
    ['freeMemory', 0],
    ['bootTime', 'time'],
    ['mcuTemp', 1],
    ...plain(2, 'mcuVoltage', 'boardVoltage', 'servoVoltage'),
  ],
  sensors: [
    ...plain(0, 'accX', 'accY', 'accZ', 'gyroX', 'gyroY', 'gyroZ', 'magX', 'magY', 'magZ'), ['imuTemp', 1],
  ],
  motors: [
    ...numbered('escRpm', 4),
    ...numbered('escTemp', 4),
    ...plain(2, 'escCurrent1', 'escCurrent2', 'escCurrent3', 'escCurrent4'),
    ...numbered('rpm', 2),
  ],
  radio: [
    ['rssi', 0, s => (s.rc === null || s.rc.rssi < 0 ? null : s.rc.rssi)],
    ...numbered('rc', 16, (s, i) => s.rc?.channels[i]),
  ],
  outputs: numbered('servo', 16),
}

/** The names of values that are numbered: one message names them all. */
const NUMBERED = /^(?<name>escRpm|escTemp|escCurrent|rpm|rc|servo)(?<number>\d+)$/u

/**
 * The message that names a value, and its number when it is one of several.
 *
 * @param id the value's name
 * @returns them
 */
function labelOf(id: string): Pick<QuickField, 'labelKey' | 'number'> {
  const parts = NUMBERED.exec(id)?.groups

  return parts === undefined
    ? { labelKey: `flight.field.${id}` }
    : { labelKey: `flight.field.${parts.name}`, number: Number(parts.number) }
}

/**
 * A value that can be shown, of a row.
 *
 * @param group its group
 * @param row the row
 * @returns the value
 */
function fieldOfRow(group: string, row: Row): QuickField {
  const [id, format, read] = row

  return { id, group, format, ...labelOf(id), read: read ?? (s => s.values[id]) }
}

/** Every value a cell can show, group by group. */
export const QUICK_FIELDS: readonly QuickField[] = Object.entries(GROUPS)
  .flatMap(([group, rows]) => rows.map(row => fieldOfRow(group, row)))

const BY_ID = new Map(QUICK_FIELDS.map(field => [field.id, field]))

/**
 * A value by its name.
 *
 * @param id the name
 * @returns the value, or undefined when there is none of that name
 */
export function quickField(id: unknown): QuickField | undefined {
  return BY_ID.get(String(id))
}

/**
 * Seconds as minutes and seconds.
 *
 * @param seconds the seconds
 * @returns the text, as 12:05
 */
function timeText(seconds: number): string {
  const whole = Math.floor(seconds)

  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/**
 * What a cell says.
 *
 * @param field the value it shows
 * @param s the vehicle's state
 * @param factor what the value is multiplied by (the unit it is shown in)
 * @returns the text; a dash while it is unknown
 */
export function fieldText(field: QuickField, s: VehicleState, factor = 1): string {
  const value = field.read(s)
  if (typeof value !== 'number') {
    return '—'
  }

  return field.format === 'time' ? timeText(value) : formatNumber(value * factor, field.format)
}
