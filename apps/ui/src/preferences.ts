// The user's settings of Flight Deck (Mission Planner's Planner page), kept in this window's storage: the units values are shown
// in, how often the vehicles are asked for their telemetry, what is done on connecting, and which messages are shown.
import { injectable } from './injectable'
import type { LinkSettings, TelemetryRates } from '@flight-deck/contract'
import { type ComputedRef, type Ref, computed } from 'vue'
import { PROVIDER_IDS } from './map/providers'
import { type SettingReader, type SettingsStorage, oneOfSetting, persisted } from './settings'
import { COORDINATE_FORMATS, type CoordinateFormat } from '@flight-deck/mission'
import { LENGTHS, type LengthUnit, SPEEDS, type SpeedUnit, type Units } from './units'

/** The settings, by name. */
export interface Preferences {
  /** The unit of heights and distances. */
  readonly length: Ref<LengthUnit>
  /** The unit of speeds. */
  readonly speed: Ref<SpeedUnit>
  /** How places are written. */
  readonly coordinates: Ref<CoordinateFormat>
  /** How often everything is asked for (Hz). */
  readonly allHz: Ref<number>
  /** How often the attitude is asked for (Hz). */
  readonly attitudeHz: Ref<number>
  /** The least severe messages shown (MAV_SEVERITY, 7 for all). */
  readonly severity: Ref<number>
  /** Whether the parameters are downloaded on connecting. */
  readonly loadParams: Ref<boolean>
  /** Where the map comes from. */
  readonly mapSource: Ref<string>
  /** Whether only the tiles that were kept are shown. */
  readonly mapOffline: Ref<boolean>
  /** The user's key of Mapbox. */
  readonly mapboxKey: Ref<string>
  /** The user's key of MapTiler. */
  readonly maptilerKey: Ref<string>
  /** The user's key of Thunderforest. */
  readonly thunderforestKey: Ref<string>
  /** The address of the user's own map. */
  readonly mapUrl: Ref<string>
  /** Whether the mission is read on connecting (into an empty Flight Planner). */
  readonly loadMission: Ref<boolean>
  /** Where other aircraft are heard of on the network ('' for nowhere). */
  readonly trafficAddress: Ref<string>
  /** Whether the vehicle is told of them. */
  readonly trafficSend: Ref<boolean>
  /** How often the position, the status, the radio's channels and the sensors are asked for (Hz; 0: as everything). */
  readonly positionHz: Ref<number>
  /** The status. */
  readonly statusHz: Ref<number>
  /** The radio's channels. */
  readonly rcHz: Ref<number>
  /** The sensors. */
  readonly sensorsHz: Ref<number>
  /** How long a vehicle is waited for (s). */
  readonly waitSeconds: Ref<number>
  /** Whether the last connection is made again at the start. */
  readonly autoConnect: Ref<boolean>
  /** Whether nothing is sent to the vehicle. */
  readonly readOnly: Ref<boolean>
  /** Whether a serial port's DTR line is on. */
  readonly dtr: Ref<boolean>
  /** Whether its RTS line is on. */
  readonly rts: Ref<boolean>
  /** The folder of the recordings ('' for the app's own). */
  readonly logFolder: Ref<string>
  /** The folder of the user's own files of the ground's heights ('' for none). */
  readonly elevationFolder: Ref<string>
  /** Whether a newer firmware is said on connecting. */
  readonly checkFirmware: Ref<boolean>
  /** How many places of the way flown the map shows (0 for all). */
  readonly trackLength: Ref<number>
  /** Whether the maps show the lines of the coordinates. */
  readonly mapGrid: Ref<boolean>
}

/** The name of a setting. */
export type PreferenceName = keyof Preferences

/** The settings, and what is made of them. */
export interface PreferencesState {
  /** The settings. */
  readonly settings: Preferences
  /** The units. */
  readonly units: ComputedRef<Units>
  /** The telemetry rates. */
  readonly rates: ComputedRef<TelemetryRates>
  /** How links are made. */
  readonly link: ComputedRef<LinkSettings>
}

/** The units of length to choose from. */
export const LENGTH_UNITS = Object.keys(LENGTHS) as LengthUnit[]

/** The units of speed to choose from. */
export const SPEED_UNITS = Object.keys(SPEEDS) as SpeedUnit[]

/**
 * Reads a whole number.
 *
 * @param min the least
 * @param max the most
 * @returns the reader
 */
const wholeNumber = (min: number, max: number): SettingReader<number> => {
  const valid = new Set<unknown>(Array.from({ length: max - min + 1 }, (_, i) => min + i))

  return raw => (valid.has(raw) ? raw as number : undefined)
}

/**
 * Reads a yes or no.
 *
 * @param raw the stored value
 * @returns it, or undefined
 */
const yesNo: SettingReader<boolean> = raw => (typeof raw === 'boolean' ? raw : undefined)

/**
 * Reads a text.
 *
 * @param raw the stored value
 * @returns it, or undefined
 */
const anyText: SettingReader<string> = raw => (typeof raw === 'string' ? raw : undefined)

/** The settings that are texts, whatever they look like. */
export const TEXT_SETTINGS = [
  'mapboxKey', 'maptilerKey', 'thunderforestKey', 'mapUrl', 'trafficAddress', 'logFolder', 'elevationFolder',
] as const

/** What each setting may be. */
const READERS: { [N in PreferenceName]: SettingReader<Preferences[N]['value']> } = {
  length: oneOfSetting(LENGTH_UNITS),
  speed: oneOfSetting(SPEED_UNITS),
  coordinates: oneOfSetting(COORDINATE_FORMATS),
  allHz: wholeNumber(1, 50),
  attitudeHz: wholeNumber(0, 100),
  severity: wholeNumber(0, 7),
  loadParams: yesNo,
  loadMission: yesNo,
  mapSource: oneOfSetting(PROVIDER_IDS),
  mapOffline: yesNo,
  mapboxKey: anyText,
  maptilerKey: anyText,
  thunderforestKey: anyText,
  mapUrl: anyText,
  trafficAddress: anyText,
  trafficSend: yesNo,
  positionHz: wholeNumber(0, 50),
  statusHz: wholeNumber(0, 50),
  rcHz: wholeNumber(0, 50),
  sensorsHz: wholeNumber(0, 50),
  waitSeconds: wholeNumber(1, 300),
  autoConnect: yesNo,
  readOnly: yesNo,
  dtr: yesNo,
  rts: yesNo,
  logFolder: anyText,
  elevationFolder: anyText,
  checkFirmware: yesNo,
  trackLength: wholeNumber(0, 5000),
  mapGrid: yesNo,
}

/**
 * Whether a value may be given to a setting.
 *
 * @param name the setting
 * @param value the value
 * @returns true when it may
 */
export function isPreference(name: string, value: unknown): name is PreferenceName {
  return Object.hasOwn(READERS, name) && READERS[name as PreferenceName](value) !== undefined
}

/**
 * The settings, read from the storage.
 *
 * @param storage the storage
 * @returns the settings
 */
export function createPreferences(storage: SettingsStorage): PreferencesState {
  const kept = <N extends PreferenceName>(name: N, fallback: Preferences[N]['value']): Preferences[N] => persisted(
    storage, `flight-deck:preference.${name}`, fallback, READERS[name],
  ) as Preferences[N]
  const settings: Preferences = {
    length: kept('length', 'm'), speed: kept('speed', 'm/s'), coordinates: kept('coordinates', 'degrees'),
    allHz: kept('allHz', 10), attitudeHz: kept('attitudeHz', 50),
    severity: kept('severity', 7), loadParams: kept('loadParams', false), loadMission: kept('loadMission', false),
    mapSource: kept('mapSource', 'osm'), mapOffline: kept('mapOffline', false), mapboxKey: kept('mapboxKey', ''),
    maptilerKey: kept('maptilerKey', ''), thunderforestKey: kept('thunderforestKey', ''), mapUrl: kept('mapUrl', ''),
    trafficAddress: kept('trafficAddress', ''), trafficSend: kept('trafficSend', false),
    positionHz: kept('positionHz', 0), statusHz: kept('statusHz', 0), rcHz: kept('rcHz', 0), sensorsHz: kept('sensorsHz', 0),
    waitSeconds: kept('waitSeconds', 10), autoConnect: kept('autoConnect', false), readOnly: kept('readOnly', false),
    dtr: kept('dtr', true), rts: kept('rts', true), logFolder: kept('logFolder', ''),
    elevationFolder: kept('elevationFolder', ''), checkFirmware: kept('checkFirmware', true),
    trackLength: kept('trackLength', 0), mapGrid: kept('mapGrid', false),
  }

  return {
    settings,
    units: computed(() => ({ length: settings.length.value, speed: settings.speed.value })),
    rates: computed(() => ({
      all: settings.allHz.value, attitude: settings.attitudeHz.value, position: settings.positionHz.value,
      status: settings.statusHz.value, rc: settings.rcHz.value, sensors: settings.sensorsHz.value,
    })),
    link: computed(() => ({
      waitSeconds: settings.waitSeconds.value, readOnly: settings.readOnly.value, dtr: settings.dtr.value,
      rts: settings.rts.value, logFolder: settings.logFolder.value, elevationFolder: settings.elevationFolder.value,
    })),
  }
}

/** The settings: what makes and provides it, what injects it, and its key. */
export const [providePreferences, usePreferences, PREFERENCES] = injectable('settings', createPreferences)
