// Mission Planner's Flight Modes page (GCSViews/ConfigurationView/ConfigFlightModes.cs), its logic: the six modes of the mode
// switch (FLTMODE1..6 on Copter and Plane, MODE1..6 on Rover) and the channel it is on (FLTMODE_CH or MODE_CH), Copter's
// Simple and Super Simple modes (the bits of SIMPLE and SUPER_SIMPLE, one a row), which row the channel's pulse selects
// (ArduCopter's switch positions, MP's readSwitch), and the names of the modes (the parameter's own, else the vehicle's
// table). Pure.
import { type ModeOption, modeOptions } from '@flight-deck/contract'
import type { EnumOption, ParamMeta } from '@flight-deck/param-metadata'

/** A vehicle's MAV_TYPE when none is heard: a quadrotor's (Copter's modes). */
const COPTER = 2

/** The rows of the page. */
export const ROWS = 6

/** The parameters of the page on this vehicle. */
export interface FlightModeParams {
  /** The six modes, in row order. */
  modes: string[]
  /** The parameter that names the switch's channel, if the vehicle has one. */
  channel: string | undefined
  /** Whether the vehicle has Copter's Simple and Super Simple (SIMPLE and SUPER_SIMPLE). */
  simple: boolean
}

/** The highest pulse (µs) of each switch position but the last (MP's readSwitch; the last is 1750 and up). */
const BAND_TOPS = [1230, 1360, 1490, 1620, 1749]

/** The channels of a receiver that a switch can be on. */
const CHANNELS = 16

/** The modes in which Simple and Super Simple mean something (MP's flightmode_SelectedIndexChanged, its names lowercased). */
const SIMPLE_MODES = [
  'althold', 'auto', 'autotune', 'land', 'loiter', 'ofloiter', 'poshold', 'rtl', 'sport', 'stabilize', 'flowhold', 'zigzag',
]

/**
 * The page's parameters: FLTMODE1..6 when the vehicle has them (Copter, Plane), else MODE1..6 (Rover); the channel's likewise.
 *
 * @param has whether the vehicle has a parameter
 * @returns the parameters
 */
export function flightModeParams(has: (name: string) => boolean): FlightModeParams {
  const rover = has('MODE1') && !has('FLTMODE1')
  const prefix = rover ? 'MODE' : 'FLTMODE'

  return {
    modes: Array.from({ length: ROWS }, (_, i) => `${prefix}${i + 1}`),
    channel: ['FLTMODE_CH', 'MODE_CH'].find(name => has(name)),
    simple: !rover && ['SIMPLE', 'SUPER_SIMPLE'].every(name => has(name)),
  }
}

/**
 * The row a pulse selects (MP's readSwitch, from ArduCopter): 0 up to 1230 µs, then 1360, 1490, 1620, 1749, and 5 above.
 *
 * @param pwm the channel's pulse (µs)
 * @returns the row, 0 to 5
 */
export function switchPosition(pwm: number): number {
  const row = BAND_TOPS.findIndex(top => Math.trunc(pwm) <= top)

  return row < 0 ? ROWS - 1 : row
}

/**
 * The pulses (µs) of a row, as MP labels them.
 *
 * @param row the row, 0 to 5
 * @returns its lowest and highest pulse (null: and up)
 */
export function bandOf(row: number): { from: number, to: number | null } {
  const from = row === 0 ? 0 : (BAND_TOPS[row - 1] ?? 0) + 1

  return { from, to: BAND_TOPS[row] ?? null }
}

/**
 * The pulse of a channel.
 *
 * @param channels the pulses of the channels (channel 1 first)
 * @param channel the channel, from 1
 * @returns its pulse, or 0 when there is none
 */
export function channelPulse(channels: readonly number[] | undefined, channel: number | undefined): number {
  return channel === undefined ? 0 : channels?.[channel - 1] ?? 0
}

/**
 * The values a parameter's description names.
 *
 * @param meta the description
 * @returns the values
 */
const namedValues = (meta: ParamMeta | undefined): number[] => Object.keys(meta?.values ?? {}).map(Number)

/**
 * The channels the mode switch can be on: those the channel's parameter names, else none (0) and all 16; with the one it is on.
 *
 * @param meta the parameter's description
 * @param now the channel it is on
 * @returns the channels, the lowest first
 */
export function channelValues(meta: ParamMeta | undefined, now: number | undefined): number[] {
  const named = namedValues(meta)
  const all = named.length > 0 ? named : Array.from({ length: CHANNELS + 1 }, (_, i) => i)

  return [...new Set([...all, now ?? 0])].sort((a, b) => a - b)
}

/**
 * Whether a bit of a mask is set.
 *
 * @param mask the mask (undefined: none set)
 * @param bit the bit, from 0
 * @returns true when it is
 */
export const hasBit = (mask: number | undefined, bit: number): boolean => Math.trunc((mask ?? 0) / 2 ** bit) % 2 === 1

/**
 * A mask with a bit set or cleared.
 *
 * @param mask the mask (undefined: none set)
 * @param bit the bit, from 0
 * @param on set it, or clear it
 * @returns the mask
 */
export function withBit(mask: number | undefined, bit: number, on: boolean): number {
  const was = mask ?? 0
  if (hasBit(was, bit) === on) {
    return was
  }

  return on ? was + 2 ** bit : was - 2 ** bit
}

/**
 * Whether Simple and Super Simple mean something in a mode (MP: names it lists, the underscores of ours aside).
 *
 * @param name the mode's name
 * @returns true when they do
 */
export function simpleApplies(name: string): boolean {
  const plain = name.toLowerCase().replaceAll(/[\s_]/gu, '')

  return SIMPLE_MODES.some(mode => plain.includes(mode))
}

/**
 * The modes of the vehicle's table, as choices.
 *
 * @param type the vehicle's MAV_TYPE (null: none heard, Copter's)
 * @returns the choices
 */
function vehicleModes(type: number | null): EnumOption[] {
  return modeOptions(type ?? COPTER).map((mode: ModeOption) => ({ value: mode.value, label: mode.name }))
}

/**
 * The choices of a mode parameter: its description's values when there are some, else the vehicle's modes.
 *
 * @param meta the parameter's description
 * @param type the vehicle's MAV_TYPE (null: none heard, Copter's)
 * @returns the choices
 */
export function modeChoices(meta: ParamMeta | undefined, type: number | null): EnumOption[] {
  const values = Object.entries(meta?.values ?? {})

  return values.length > 0
    ? values.map(([value, label]) => ({ value: Number(value), label }))
    : vehicleModes(type)
}

/**
 * The name of a mode among the choices.
 *
 * @param choices the choices
 * @param value the mode
 * @returns its name, or the number
 */
export function choiceName(choices: readonly EnumOption[], value: number | undefined): string {
  return choices.find(choice => choice.value === value)?.label ?? (value === undefined ? '' : String(value))
}
