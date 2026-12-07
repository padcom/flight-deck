// The manifest of ArduPilot's firmware server (https://firmware.ardupilot.org/manifest.json.gz): every build of every version
// for every board, over a hundred thousand. Of those, the ones that can be written here: .apj files of ArduPilot 4.4 and newer
// for vehicles, and for devices on their CAN bus (AP_Periph).

/** The kinds of vehicle there is firmware for, as they are offered. */
export const FIRMWARE_VEHICLES = ['Copter', 'Heli', 'Plane', 'Rover', 'Sub', 'AntennaTracker', 'Blimp', 'AP_Periph'] as const

/** A kind of vehicle there is firmware for. */
export type FirmwareVehicle = typeof FIRMWARE_VEHICLES[number]

/** How finished a build is. */
export type FirmwareChannel = 'stable' | 'beta' | 'dev'

/** A build. */
export interface FirmwareBuild {
  /** The board's name (`CubeOrange`). */
  platform: string
  /** The board's id. */
  boardId: number
  /** The board's USB ids (`1209:5741`, hexadecimal). */
  usb: string[]
  /** The kind of vehicle. */
  vehicle: FirmwareVehicle
  /** How finished it is. */
  channel: FirmwareChannel
  /** The version (`4.6.3`). */
  version: string
  /** Whether it is the version the server calls the current official one. */
  official: boolean
  /** Where it is. */
  url: string
}

/** A manifest's entry, as far as it is used. */
interface RawBuild {
  'format': string
  'vehicletype': string
  'mav-type'?: string
  'mav-firmware-version'?: string
  'mav-firmware-version-type': string
  'platform': string
  'board_id'?: number
  'url': string
  'USBID'?: string[]
}

/** The oldest version offered (docs/REQUIREMENTS.md, R1a). */
const OLDEST = '4.4'

/**
 * A version's numbers.
 *
 * @param version the version
 * @returns its numbers
 */
function numbersOf(version: string): number[] {
  return version.split('.').map(Number)
}

/**
 * Compares two versions.
 *
 * @param a one
 * @param b the other
 * @returns negative when `a` is the older
 */
export function compareVersions(a: string, b: string): number {
  const other = numbersOf(b)
  const differs = numbersOf(a).map((n, i) => n - (other[i] ?? 0)).find(d => d !== 0)

  return differs ?? 0
}

/**
 * The kind of vehicle of an entry.
 *
 * @param raw the entry
 * @returns the kind, or undefined for what is no vehicle
 */
function vehicleOf(raw: RawBuild): FirmwareVehicle | undefined {
  const name = raw['mav-type'] === 'HELICOPTER' ? 'Heli' : raw.vehicletype

  return FIRMWARE_VEHICLES.find(v => v === name)
}

/**
 * How finished an entry's build is.
 *
 * @param type the server's words (`OFFICIAL`, `STABLE-4.6.3`, `BETA`, `DEV`)
 * @returns the channel
 */
function channelOf(type: string): FirmwareChannel {
  const name = type.toLowerCase()

  return name === 'beta' || name === 'dev' ? name : 'stable'
}

/**
 * Whether an entry can be written here.
 *
 * @param raw the entry
 * @returns true when it can
 */
function usable(raw: RawBuild): boolean {
  if (raw.format !== 'apj' || !Number.isInteger(raw.board_id)) {
    return false
  }
  const version = String(raw['mav-firmware-version'])

  return /^\d+\.\d+\.\d+$/u.test(version) && compareVersions(version, OLDEST) >= 0
}

/**
 * A USB id as the ports have it.
 *
 * @param id the manifest's (`0x1209/0x5741`)
 * @returns the id (`1209:5741`)
 */
function usbId(id: string): string {
  return id.toLowerCase().replaceAll('0x', '').replace('/', ':')
}

/**
 * The USB ids of an entry.
 *
 * @param ids the manifest's
 * @returns the ids
 */
function usbIds(ids: string[] | undefined): string[] {
  return (ids ?? []).map(usbId)
}

/**
 * The build of an entry.
 *
 * @param raw the entry
 * @returns the build, in a list; none for what cannot be written here
 */
function buildOf(raw: RawBuild): FirmwareBuild[] {
  const vehicle = vehicleOf(raw)
  if (vehicle === undefined || !usable(raw)) {
    return []
  }
  const type = raw['mav-firmware-version-type']

  return [{
    platform: raw.platform, boardId: raw.board_id!, usb: usbIds(raw.USBID), vehicle, channel: channelOf(type),
    version: raw['mav-firmware-version']!, official: type === 'OFFICIAL', url: raw.url,
  }]
}

/**
 * The builds of a manifest that can be written here.
 *
 * @param text the manifest
 * @returns the builds; throws when it is no manifest
 */
export function readManifest(text: string): FirmwareBuild[] {
  const { firmware } = JSON.parse(text) as { firmware?: RawBuild[] }
  if (!Array.isArray(firmware)) {
    throw new Error('not a firmware manifest')
  }

  return firmware.flatMap(buildOf)
}

/** A build for a device on a vehicle's CAN bus (an AP_Periph). */
export interface PeripheralBuild {
  /** The device's name (`MatekL431-GPS`). */
  platform: string
  /** The version. */
  version: string
  /** Where it is. */
  url: string
}

/**
 * The official builds of a manifest for devices on the CAN bus.
 *
 * @param text the manifest
 * @returns the builds
 */
export function readPeripherals(text: string): PeripheralBuild[] {
  const { firmware = [] } = JSON.parse(text) as { firmware?: RawBuild[] }

  return firmware
    .filter(raw => `${raw.vehicletype} ${raw.format} ${raw['mav-firmware-version-type']}` === 'AP_Periph bin OFFICIAL')
    .map(raw => ({ platform: raw.platform, version: String(raw['mav-firmware-version']), url: raw.url }))
}

/**
 * The build for a device.
 *
 * @param builds every build
 * @param name the device's name, as it says it (`org.ardupilot.MatekL431-GPS`)
 * @returns the build, or undefined when there is none
 */
export function peripheralOf(builds: readonly PeripheralBuild[], name: string): PeripheralBuild | undefined {
  return builds.find(({ platform }) => name.split('.').at(-1) === platform)
}

/** The channels, the most finished first. */
const CHANNELS: readonly FirmwareChannel[] = ['stable', 'beta', 'dev']

/**
 * The order builds are offered in: the most finished first, then the newest.
 *
 * @param a one
 * @param b the other
 * @returns negative when `a` comes first
 */
function offerOrder(a: FirmwareBuild, b: FirmwareBuild): number {
  return CHANNELS.indexOf(a.channel) - CHANNELS.indexOf(b.channel) || compareVersions(b.version, a.version)
}

/**
 * The builds for a board and a kind of vehicle, each version of a channel once (the official one is there twice).
 *
 * @param builds every build
 * @param platform the board's name
 * @param vehicle the kind of vehicle
 * @returns the builds, in the order they are offered in
 */
export function releasesOf(builds: readonly FirmwareBuild[], platform: string, vehicle: FirmwareVehicle): FirmwareBuild[] {
  const mine = builds.filter(b => b.platform === platform && b.vehicle === vehicle)
  const one = new Map<string, FirmwareBuild>()

  for (const build of mine.toSorted((a, b) => Number(a.official) - Number(b.official))) {
    one.set(`${build.channel} ${build.version}`, build)
  }

  return [...one.values()].sort(offerOrder)
}
