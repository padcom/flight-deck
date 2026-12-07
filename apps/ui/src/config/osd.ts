// The onboard OSD's screens (Mission Planner's Onboard OSD): what ArduPilot draws over the analog video, each thing of a screen
// with parameters of its own for whether it is shown and where (OSDn_<item>_EN, _X, _Y). Pure.

/** The columns of a picture. */
export const COLUMNS = 30

/** The rows of a picture, by the video's system. */
export const ROWS = { PAL: 16, NTSC: 13 } as const

/** A video system. */
export type Video = keyof typeof ROWS

/** A thing on a screen. */
export interface OsdItem {
  /** Its name in the parameters (`ALTITUDE`). */
  id: string
  /** The parameter that shows it. */
  en: string
  /** The parameter of its column. */
  x: string
  /** The parameter of its row. */
  y: string
}

/** A place in a picture. */
export interface Place {
  /** The column, from the left. */
  x: number
  /** The row, from the top. */
  y: number
}

/** What each thing looks like, about: a row a line. One that is not here is its name. */
const LOOKS: Readonly<Record<string, string>> = {
  ALTITUDE: '120m', BAT_VOLT: '16.2V', RSSI: '⌁99', CURRENT: '12.5A', BATUSED: '850mAh', SATS: '⌖14', FLTMODE: 'LOIT',
  MESSAGE: 'MESSAGES ARE SHOWN HERE', GSPEED: 'G 36km/h', HOME: '⌂↑ 250m', HEADING: '090°', THROTTLE: '45%', WIND: 'W→ 12km/h',
  COMPASS: 'N──.──E──.──S', HORIZON: '─────────', ASPEED: 'A 40km/h', VSPEED: '↑1.5m/s', ESCTEMP: '45°C', ESCRPM: '8500rpm',
  ESCAMPS: '12.5A', GPSLAT: '52.2296756', GPSLONG: '21.0122287', ROLL: '⟳ 5°', PITCH: '↕ 2°', TEMP: '25°C', HDOP: 'HD0.8',
  WAYPOINT: '3→ 120m', XTRACK: 'X 2m', DIST: '1.25km', STATS: 'STATISTICS', FLTIME: '05:32', CLIMBEFF: '12mAh', EFF: '95mAh',
  BTEMP: '24°C', ATEMP: '21°C', BAT2_VLT: '16.1V', BAT2USED: '420mAh', ASPD1: '40km/h', ASPD2: '41km/h', CLK: '12:30',
  SIDEBARS: '┤         ├', CRSSHAIR: '+', HOMEDIST: '250m', HOMEDIR: '↑', POWER: '200W', CELLVOLT: '4.05V', BATTBAR: '▮▮▮▮▯',
  ARMING: 'DISARMED', PLUSCODE: '9G4362H5+V4', CALLSIGN: 'CALLSIGN', CURRENT2: '11.8A', VTX_PWR: '200mW', TER_HGT: '85m',
  AVGCELLV: '4.05V', RESTVOLT: '16.4V', FENCE: '◫', RNGF: '2.35m', ACRVOLT: '4.10V', RPM: '1500rpm', LINK_Q: 'LQ 99',
  RC_PWR: '100mW', RSSIDBM: '-60dBm', RC_SNR: '12dB', RC_ANT: 'ANT1', RC_LQ: '2:99',
}

/**
 * What a thing looks like.
 *
 * @param id the thing
 * @returns its letters
 */
export function lookOf(id: string): string {
  return LOOKS[id] ?? id
}

/**
 * The screens a vehicle has.
 *
 * @param names its parameters
 * @returns their numbers
 */
export function screensOf(names: Iterable<string>): number[] {
  const numbers = [...names].flatMap(name => /^OSD(?<n>\d)_\w+_EN$/u.exec(name)?.groups?.n ?? [])

  return [...new Set(numbers)].map(Number).sort((a, b) => a - b)
}

/**
 * The things of a screen: those with all three parameters.
 *
 * @param screen the screen
 * @param names the vehicle's parameters
 * @returns the things, by name
 */
export function itemsOf(screen: number, names: Iterable<string>): OsdItem[] {
  const all = new Set(names)
  const start = `OSD${screen}_`
  const ids = [...all].filter(name => name.startsWith(start) && name.endsWith('_EN')).map(name => name.slice(start.length, -3))

  return ids.sort()
    .map(id => ({ id, en: `${start}${id}_EN`, x: `${start}${id}_X`, y: `${start}${id}_Y` }))
    .filter(item => all.has(item.x) && all.has(item.y))
}

/**
 * The vehicle's parameters of the OSD besides where things are: a screen's own, or those of all screens.
 *
 * @param screen the screen, or null for those of all
 * @param names the vehicle's parameters
 * @returns the parameters
 */
export function settingsOf(screen: number | null, names: Iterable<string>): string[] {
  const all = [...names]
  const placed = new Set(screen === null ? [] : itemsOf(screen, all).flatMap(item => [item.en, item.x, item.y]))
  const start = screen === null ? 'OSD_' : `OSD${screen}_`

  return all.filter(name => name.startsWith(start) && !placed.has(name)).sort()
}

/**
 * A place in the picture nearest to one that may be outside.
 *
 * @param place the place
 * @param video the video's system
 * @returns the place in the picture
 */
export function inside(place: Place, video: Video): Place {
  const within = (value: number, size: number): number => Math.min(size - 1, Math.max(0, Math.round(value)))

  return { x: within(place.x, COLUMNS), y: within(place.y, ROWS[video]) }
}

/**
 * What copies the things of a screen to another: the parameters, each with that of the other screen.
 *
 * @param from the screen
 * @param to the other
 * @param names the vehicle's parameters
 * @returns the pairs
 */
export function copies(from: number, to: number, names: Iterable<string>): [string, string][] {
  const all = new Set(names)

  return itemsOf(from, all).flatMap(({ en, x, y }) => [en, x, y])
    .map((name): [string, string] => [name, name.replace(`OSD${from}_`, `OSD${to}_`)])
    .filter(([, name]) => all.has(name))
}

/** Where the arrow keys move a thing. */
const STEPS: Readonly<Record<string, Place>> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
}

/**
 * Where a key moves a thing.
 *
 * @param key the key
 * @param from where it is
 * @param video the video's system
 * @returns where to, or null for another key
 */
export function moved(key: string, from: Place, video: Video): Place | null {
  const step = STEPS[key]

  return step === undefined ? null : inside({ x: from.x + step.x, y: from.y + step.y }, video)
}
