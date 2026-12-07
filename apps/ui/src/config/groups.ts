// The Setup pages that are a group of the vehicle's parameters: those of a library of ArduPilot's, by name. Mission Planner
// builds most of them in code (one field per parameter it finds), or shows only a few of them. Pure.
import type { PageDescriptor } from './descriptor'

/** The parameters of each page, by page id. */
const GROUPS: Readonly<Record<string, RegExp>> = {
  'setup.heli-setup': /^(?:H|IM)_/u,
  'setup.adsb': /^(?:ADSB|AVD)_/u,
  'setup.can-gps-order': /^GPS(?:\d?_CAN|_AUTO_SWITCH|_PRIMARY)/u,
  'setup.battery-monitor': /^BATT_/u,
  'setup.battery-monitor-2': /^BATT2_/u,
  'setup.dronecan': /^CAN_/u,
  'setup.range-finder': /^RNGFND/u,
  'setup.airspeed': /^ARSPD/u,
  'setup.osd': /^(?:SR\d|MAV\d)_/u,
  'setup.camera-gimbal': /^(?:MNT|CAM)\d?_/u,
  'config.basic-tuning-copter':
    /^(?:ATC_INPUT_TC|ATC_RAT_(?:RLL|PIT)_[PID]|PILOT_ACC\w*_Z|PSC_(?:ACCZ|D_ACC)_[PI]|MOT_THST_HOVER)$/u,
  'setup.fft-setup': /^(?:FFT|INS_HNTCH|INS_HNTC2)_/u,
}

/** The order of names: numbers in them by their size. */
const NAMES = new Intl.Collator('en', { numeric: true })

/**
 * Whether a page is a group of parameters.
 *
 * @param id the page
 * @returns true when it is
 */
export function isGroup(id: string): boolean {
  return GROUPS[id] !== undefined
}

/**
 * A page that is a group of parameters, as the vehicle has them.
 *
 * @param id the page
 * @param screen its screen's class in Mission Planner
 * @param names the vehicle's parameters
 * @returns the page, or undefined for one that is no group
 */
export function groupPage(id: string, screen: string, names: Iterable<string>): PageDescriptor | undefined {
  const group = GROUPS[id]
  if (group === undefined) {
    return undefined
  }
  const own = [...names].filter(name => group.test(name)).sort(NAMES.compare)

  return { screen, items: own.map(name => ({ kind: 'param', id: name, control: name })), actions: [] }
}
