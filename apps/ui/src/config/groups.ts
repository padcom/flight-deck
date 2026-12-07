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
  'setup.fft-setup': /^(?:FFT|INS_HNTCH|INS_HNTC2|INS_LOG_BAT)_/u,
}

/** The sections of a page, in order: a parameter is in the first that has it. */
const SECTIONS: Readonly<Record<string, readonly (readonly [string, RegExp])[]>> = {
  'setup.heli-setup': [
    ['swash', /^H_(?:SV|SW|FLYBAR|CYC|COL)_?(?!YAW)/u],
    ['governor', /^H_RSC_GOV_/u],
    ['throttle', /^H_RSC_/u],
    ['other', /^/u],
  ],
}

/** The order of names: numbers in them by their size. */
const NAMES = new Intl.Collator('en', { numeric: true })

/**
 * Parameters in the sections of a page.
 *
 * @param sections its sections (none: one, without a heading)
 * @param names the parameters, in order
 * @returns what the page shows
 */
function inSections(sections: (typeof SECTIONS)[string] | undefined, names: readonly string[]): PageDescriptor['items'] {
  const items = (own: readonly string[]) => own.map(id => ({ kind: 'param' as const, id, control: id }))
  const sectionOf = (name: string): string | undefined => sections?.find(([, own]) => own.test(name))?.[0]
  const filled = sections?.filter(([id]) => names.some(name => sectionOf(name) === id))

  return filled?.flatMap(([id]) => [
    { kind: 'head' as const, id, label: { key: `setup.section.${id}`, text: id } },
    ...items(names.filter(name => sectionOf(name) === id)),
  ]) ?? items(names)
}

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

  return { screen, items: inSections(SECTIONS[id], own), actions: [] }
}
