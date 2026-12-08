// What the HUD says of the vehicle's health: the alarms over the picture (a failsafe, a sensor that fails, the messages that
// matter), and the cells under it that change colour. Pure.
import type { VehicleMessage, VehicleState } from '@flight-deck/contract'

/** An alarm: a message of the interface, or the vehicle's own words. */
export type Alarm = { key: string } | { text: string }

/** How a value is drawn. */
export type Tone = 'default' | 'warn' | 'error'

/** A cell: the part of its message's key, its message's parameters (none: not known) and how it is drawn. */
export interface HealthCell {
  /** Its label is `flight.health.<id>`, its words `flight.health.says.<id>`. */
  id: string
  /** The parameters of its words, or null when it is not known. */
  says: Record<string, number | string> | null
  /** How it is drawn. */
  tone: Tone
}

/** How long a message stays over the HUD (ms). */
export const ALARM_MS = 10_000

/** The worst severity that is only listed (MAV_SEVERITY_WARNING). */
const WARNING = 4

/** How many messages are over the HUD at once. */
const MESSAGES = 3

/** MAV_STATE_CRITICAL: a failsafe. */
const CRITICAL = 5

/** The sensors that are said to fail, in Mission Planner's order, by their bits of MAV_SYS_STATUS_SENSOR. */
const SENSORS = new Map<string, number>([
  ['gyro', 0x1],
  ['accel', 0x2],
  ['compass', 0x4],
  ['baro', 0x8],
  ['gps', 0x20],
  ['lidar', 0x100],
  ['flow', 0x40],
  ['vision', 0x80],
  ['terrain', 0x400000],
  ['geofence', 0x100000],
  ['ahrs', 0x200000],
  ['radio', 0x10000],
  ['logging', 0x1000000],
  ['battery', 0x2000000],
  ['proximity', 0x4000000],
  ['satcom', 0x8000000],
  ['airspeed', 0x10],
  ['propulsion', 0x40000000],
])

/** Names of the GPS fixes, by GPS_FIX_TYPE. */
export const FIXES = ['none', 'none', '2d', '3d', 'dgps', 'float', 'fixed', 'static', 'ppp']

/**
 * The alarms of a vehicle.
 *
 * @param s the vehicle's state
 * @returns the alarms, the gravest first
 */
export function stateAlarms(s: VehicleState): Alarm[] {
  const bad = s.values.sensorsBad ?? 0
  const alarms = [
    { id: 'failsafe', on: s.heartbeat?.systemStatus === CRITICAL },
    { id: 'safety', on: s.values.outputsSafe === 1 },
    { id: 'fence', on: s.values.fenceBreached === 1 },
    ...[...SENSORS].map(([id, bit]) => ({ id, on: Math.floor(bad / bit) % 2 === 1 })),
  ]

  return alarms.filter(({ on }) => on).map(({ id }) => ({ key: `flight.alarm.${id}` }))
}

/**
 * The messages that matter said lately, each once.
 *
 * @param messages the vehicle's messages, oldest first
 * @param now the time now (ms)
 * @returns the alarms, the newest first
 */
export function messageAlarms(messages: readonly VehicleMessage[], now: number): Alarm[] {
  const lately = messages.filter(({ severity, at }) => severity < WARNING && now - at < ALARM_MS).map(({ text }) => text)

  return [...new Set(lately.reverse())].slice(0, MESSAGES).map(text => ({ text }))
}

/**
 * The tone of a value that is bad when it is high.
 *
 * @param value the value
 * @param warn where it begins to be
 * @param error where it is
 * @returns the tone
 */
function high(value: number, warn: number, error: number): Tone {
  return value >= error ? 'error' : value >= warn ? 'warn' : 'default'
}

/**
 * The largest of the values known.
 *
 * @param s the vehicle's state
 * @param names the values' names
 * @returns the largest, or null when none is known
 */
function largest(s: VehicleState, names: readonly string[]): number | null {
  const known = names.map(name => s.values[name]).filter(value => typeof value === 'number')

  return known.length === 0 ? null : Math.max(...known)
}

/**
 * A cell of one number.
 *
 * @param id the cell
 * @param value the number, or null when it is not known
 * @param tone how it is drawn
 * @returns the cell
 */
function cell(id: string, value: number | null | undefined, tone: (value: number) => Tone): HealthCell {
  return typeof value === 'number' ? { id, says: { value }, tone: tone(value) } : { id, says: null, tone: 'default' }
}

/**
 * A GPS receiver's cell.
 *
 * @param id the cell
 * @param fix its fix
 * @param satellites how many satellites it uses
 * @returns the cell
 */
function gpsCell(id: string, fix: number | null | undefined, satellites: number | null | undefined): HealthCell {
  return typeof fix === 'number'
    ? { id, says: { fix: FIXES[fix]!, value: Number(satellites) }, tone: high(3 - fix, 1, 2) }
    : { id, says: null, tone: 'default' }
}

/**
 * The tone of a battery by its voltage.
 *
 * @param volts the voltage
 * @param low the voltage it is low at (0: not set)
 * @param critical the voltage it is critical at (0: not set)
 * @returns the tone
 */
export function batteryTone(volts: number, low: number, critical: number): Tone {
  return volts <= critical ? 'error' : volts <= low ? 'warn' : 'default'
}

/**
 * The cells of a vehicle's health. A second GPS is there only once it is heard of.
 *
 * @param s the vehicle's state
 * @returns the cells
 */
export function healthCells(s: VehicleState): HealthCell[] {
  const { values, gps } = s
  const second = values.gps2Fix === undefined ? [] : [gpsCell('gps2', values.gps2Fix, values.gps2Satellites)]

  return [
    gpsCell('gps', gps?.fix, gps?.satellites),
    ...second,
    cell('ekf', largest(s, ['ekfVelocity', 'ekfHorizontal', 'ekfVertical', 'ekfCompass']), value => high(value, 0.5, 0.8)),
    cell('vibration', largest(s, ['vibeX', 'vibeY', 'vibeZ']), value => high(value, 30, 60)),
    cell('link', values.linkQuality, value => high(100 - value, 20, 50)),
  ]
}
