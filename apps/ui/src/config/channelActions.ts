// The Channel Actions page, its logic: what each channel of the radio does (RCn_OPTION, ArduPilot's auxiliary functions), where
// its switch is now (RC_Channel::read_3pos_switch), and what of it ArduPilot will not arm with (AP_Arming: two channels of the
// same action, and an action on the channel of the flight modes). Pure.
import { hasBit } from './flightModes'
import { isPulse } from './radioCal'

/** The most channels a vehicle has options of. */
const CHANNELS = 16

/** Below the first a switch is low, above the second it is high (µs). */
const TRIGGER = { low: 1200, high: 1800 } as const

/** The bit of RC_OPTIONS that turns the switches of reversed channels round. */
const SWITCH_REVERSAL = 7

/** Where a switch is. */
export type SwitchAt = 'low' | 'middle' | 'high'

/**
 * The parameter that says what a channel does.
 *
 * @param channel the channel, from 1
 * @returns its name
 */
export const optionOf = (channel: number): string => `RC${channel}_OPTION`

/**
 * The channels whose action can be set.
 *
 * @param has whether the vehicle has a parameter
 * @returns them, from 1
 */
export function actionChannels(has: (name: string) => boolean): number[] {
  return Array.from({ length: CHANNELS }, (_, i) => i + 1).filter(n => has(optionOf(n)))
}

/**
 * Whether a channel's switch is turned round: it is reversed, and the vehicle heeds that for switches.
 *
 * @param channel the channel
 * @param valueOf the vehicle's value of a parameter
 * @returns true when it is
 */
export function isTurned(channel: number, valueOf: (name: string) => number | undefined): boolean {
  return valueOf(`RC${channel}_REVERSED`) === 1 && hasBit(valueOf('RC_OPTIONS'), SWITCH_REVERSAL)
}

/** Where a switch is that is turned round. */
const TURNED: Readonly<Record<SwitchAt, SwitchAt>> = { low: 'high', middle: 'middle', high: 'low' }

/**
 * Where a switch that is not turned round is.
 *
 * @param pulse its pulse (µs)
 * @returns where
 */
function plainAt(pulse: number): SwitchAt {
  if (pulse < TRIGGER.low) {
    return 'low'
  }

  return pulse > TRIGGER.high ? 'high' : 'middle'
}

/**
 * Where a switch is, by its pulse.
 *
 * @param pulse the pulse (µs)
 * @param turned whether it is turned round
 * @returns where, or null when there is no pulse
 */
export function switchAt(pulse: number | undefined, turned: boolean): SwitchAt | null {
  if (!isPulse(pulse)) {
    return null
  }
  const at = plainAt(pulse)

  return turned ? TURNED[at] : at
}

/** A channel and its action (0: none). */
export interface ChannelAction {
  /** The channel. */
  channel: number
  /** Its action. */
  action: number
}

/**
 * The channels that have the same action as another.
 *
 * @param all every channel
 * @returns them, a group for each action
 */
export function sameActions(all: readonly ChannelAction[]): number[][] {
  const actions = [...new Set(all.map(one => one.action))].filter(action => action > 0)

  return actions.map(action => all.filter(one => one.action === action).map(one => one.channel)).filter(group => group.length > 1)
}
