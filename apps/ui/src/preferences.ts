// The user's settings of Flight Deck (Mission Planner's Planner page), kept in this window's storage: the units values are shown
// in, how often the vehicles are asked for their telemetry, what is done on connecting, and which messages are shown.
import { injectable } from './injectable'
import type { Args } from '@flight-deck/commands'
import type { LinkSettings, TelemetryRates } from '@flight-deck/contract'
import { type ComputedRef, type Ref, computed } from 'vue'
import { PROVIDER_IDS } from './map/providers'
import { languageNow } from './i18n'
import { LANGUAGE_CODES } from './i18n/languages'
import { VOICE_LANGUAGES, spokenLanguage } from './voice/languages'
import { type SettingReader, type SettingsStorage, oneOfSetting, persisted } from './settings'
import { COORDINATE_FORMATS, type CoordinateFormat } from '@flight-deck/mission'
import { LENGTHS, type LengthUnit, SPEEDS, type SpeedUnit, type Units } from './units'

/** The settings, by name. */
export interface Preferences {
  /** The language ('system': the computer's). */
  readonly language: Ref<string>
  /** The unit of heights and distances. */
  readonly length: Ref<LengthUnit>
  /** The unit of heights ('same': that of distances). */
  readonly height: Ref<LengthUnit | 'same'>
  /** Whether what comes on a link is kept as it comes, too. */
  readonly rawLog: Ref<boolean>
  /** Whether Google Earth may ask where the vehicle is. */
  readonly kmlServer: Ref<boolean>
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
  /** Whether beeps say how fast the vehicle climbs. */
  readonly vario: Ref<boolean>
  /** Whether the map says how disturbed the earth's magnetic field is. */
  readonly kIndex: Ref<boolean>
  /** Whether the pages for experts are shown. */
  readonly expertPages: Ref<boolean>
  /** The password of Setup and Config, sealed ('' for none). */
  readonly password: Ref<string>
  /** Whether they show the airports. */
  readonly airports: Ref<boolean>
  /** How far from home Flight Data's map has a circle (m; 0: none). */
  readonly rangeCircle: Ref<number>
  /** Whether it shows how far the vehicle can fly and still get home. */
  readonly reach: Ref<boolean>
  /** Whether Flight Data's map has a legend of its lines. */
  readonly legend: Ref<boolean>
  /** How much of the battery is to be left when the vehicle is home (%). */
  readonly reserve: Ref<number>
  /** Whether a mission is written as a file (faster). */
  readonly fastMission: Ref<boolean>
  /** Whether the HUD's horizon stays level, and the aircraft on it rolls. */
  readonly hudFixed: Ref<boolean>
  /** How many cells the battery has, for the voltage of one (0: it isn't shown). */
  readonly batteryCells: Ref<number>
  /** Whether messages are spoken. */
  readonly voice: Ref<boolean>
  /** Whether only while the motors are armed. */
  readonly voiceArmedOnly: Ref<boolean>
  /** Whether the flight modes are. */
  readonly voiceModes: Ref<boolean>
  /** Whether the waypoints are. */
  readonly voiceWaypoints: Ref<boolean>
  /** Whether arming and disarming is. */
  readonly voiceArming: Ref<boolean>
  /** Whether what becomes of the connection is. */
  readonly voiceLink: Ref<boolean>
  /** Whether the vehicle's warnings are. */
  readonly voiceMessages: Ref<boolean>
  /** Whether the user's own warnings are. */
  readonly voiceWarnings: Ref<boolean>
  /** The language messages are spoken in ('': the app's, or English). */
  readonly voiceLanguage: Ref<string>
  /** How loud (%). */
  readonly voiceVolume: Ref<number>
  /** The battery is said to be low below this (%; 0: never). */
  readonly voiceBattery: Ref<number>
  /** The height is at this (m; 0: never). */
  readonly voiceAltitude: Ref<number>
  /** The ground speed is below this (m/s; 0: never). */
  readonly voiceGroundspeed: Ref<number>
  /** The airspeed is below this (m/s; 0: never). */
  readonly voiceAirspeed: Ref<number>
  /** How often the height and speed are spoken (s; 0: never). */
  readonly voiceStatus: Ref<number>
}

/** The name of a setting. */
export type PreferenceName = keyof Preferences

/** The settings, and what is made of them. */
export interface PreferencesState {
  /** The settings. */
  readonly settings: Preferences
  /** The speed each serial port was last used at. */
  readonly portSpeeds: Ref<Readonly<Record<string, number>>>
  /** What the last connection was made with. */
  readonly connection: Ref<Args>
  /** The language messages are spoken in. */
  readonly spoken: ComputedRef<string>
  /** The units. */
  readonly units: ComputedRef<Units>
  /** The telemetry rates. */
  readonly rates: ComputedRef<TelemetryRates>
  /** How links are made. */
  readonly link: ComputedRef<LinkSettings>
}

/** The languages to choose from. */
export const LANGUAGES = ['system', ...LANGUAGE_CODES]

/** The units of length to choose from. */
export const LENGTH_UNITS = Object.keys(LENGTHS) as LengthUnit[]

/** The units of height to choose from. */
export const HEIGHT_UNITS = ['same', ...LENGTH_UNITS] as const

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

/** What each setting is at first. */
const DEFAULTS: { [N in PreferenceName]: Preferences[N]['value'] } = {
  language: 'system',
  length: 'm',
  height: 'same',
  rawLog: false,
  kmlServer: false,
  speed: 'm/s',
  coordinates: 'degrees',
  allHz: 10,
  attitudeHz: 50,
  severity: 7,
  loadParams: false,
  loadMission: false,
  mapSource: 'osm',
  mapOffline: false,
  mapboxKey: '',
  maptilerKey: '',
  thunderforestKey: '',
  mapUrl: '',
  trafficAddress: '',
  trafficSend: false,
  positionHz: 0,
  statusHz: 0,
  rcHz: 0,
  sensorsHz: 0,
  waitSeconds: 10,
  autoConnect: false,
  readOnly: false,
  dtr: true,
  rts: true,
  logFolder: '',
  elevationFolder: '',
  checkFirmware: true,
  trackLength: 0,
  mapGrid: false,
  vario: false,
  kIndex: false,
  expertPages: true,
  password: '',
  airports: false,
  rangeCircle: 0,
  reach: true,
  legend: true,
  reserve: 20,
  hudFixed: false,
  fastMission: false,
  batteryCells: 0,
  voice: true,
  voiceArmedOnly: false,
  voiceModes: true,
  voiceWaypoints: true,
  voiceArming: true,
  voiceLink: true,
  voiceMessages: true,
  voiceWarnings: true,
  voiceLanguage: '',
  voiceVolume: 100,
  voiceBattery: 30,
  voiceAltitude: 0,
  voiceGroundspeed: 0,
  voiceAirspeed: 0,
  voiceStatus: 0,
}

/** What each setting may be. */
const READERS: { [N in PreferenceName]: SettingReader<Preferences[N]['value']> } = {
  language: oneOfSetting(LANGUAGES),
  length: oneOfSetting(LENGTH_UNITS),
  height: oneOfSetting(HEIGHT_UNITS),
  rawLog: yesNo,
  kmlServer: yesNo,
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
  vario: yesNo,
  kIndex: yesNo,
  expertPages: yesNo,
  password: raw => (/^(?:[^:]+:[0-9a-f]{64})?$/u.test(String(raw)) ? String(raw) : undefined),
  airports: yesNo,
  rangeCircle: wholeNumber(0, 50_000),
  reach: yesNo,
  legend: yesNo,
  reserve: wholeNumber(0, 60),
  hudFixed: yesNo,
  fastMission: yesNo,
  batteryCells: wholeNumber(0, 24),
  voice: yesNo,
  voiceArmedOnly: yesNo,
  voiceModes: yesNo,
  voiceWaypoints: yesNo,
  voiceArming: yesNo,
  voiceLink: yesNo,
  voiceMessages: yesNo,
  voiceWarnings: yesNo,
  voiceLanguage: oneOfSetting(['', ...VOICE_LANGUAGES]),
  voiceVolume: wholeNumber(0, 100),
  voiceBattery: wholeNumber(0, 50),
  voiceAltitude: wholeNumber(0, 1000),
  voiceGroundspeed: wholeNumber(0, 100),
  voiceAirspeed: wholeNumber(0, 100),
  voiceStatus: wholeNumber(0, 600),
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
 * Reads what the last connection was made with.
 *
 * @param raw what was stored
 * @returns it, or undefined
 */
const connection: SettingReader<Args> = raw => {
  const args = Object(raw) as Args

  return Object.values(args).every(value => ['string', 'number'].includes(typeof value)) ? args : undefined
}

/**
 * Reads the speeds of the serial ports.
 *
 * @param raw what was stored
 * @returns the speeds, or undefined
 */
const portSpeeds: SettingReader<Readonly<Record<string, number>>> = raw => {
  const speeds = Object(raw) as Record<string, number>

  return Object.values(speeds).every(speed => typeof speed === 'number') ? speeds : undefined
}

/**
 * The units chosen.
 *
 * @param settings the settings
 * @returns the units
 */
function unitsOf(settings: Preferences): Units {
  const { length, height, speed } = settings

  return { length: length.value, height: height.value === 'same' ? length.value : height.value, speed: speed.value }
}

/**
 * The settings, read from the storage.
 *
 * @param storage the storage
 * @returns the settings
 */
export function createPreferences(storage: SettingsStorage): PreferencesState {
  const names = Object.keys(DEFAULTS) as PreferenceName[]
  const settings = Object.fromEntries(names.map(name => [name, persisted<unknown>(
    storage, `flight-deck:preference.${name}`, DEFAULTS[name], READERS[name],
  )])) as unknown as Preferences

  return {
    settings,
    portSpeeds: persisted(storage, 'flight-deck:port-speeds', {}, portSpeeds),
    connection: persisted<Args>(storage, 'flight-deck:connection', {}, connection),
    spoken: computed(() => spokenLanguage(
      settings.voiceLanguage.value, languageNow(settings.language.value), navigator.languages,
    )),
    units: computed(() => unitsOf(settings)),
    rates: computed(() => ({
      all: settings.allHz.value, attitude: settings.attitudeHz.value, position: settings.positionHz.value,
      status: settings.statusHz.value, rc: settings.rcHz.value, sensors: settings.sensorsHz.value,
    })),
    link: computed(() => ({
      waitSeconds: settings.waitSeconds.value, readOnly: settings.readOnly.value, dtr: settings.dtr.value,
      rts: settings.rts.value, logFolder: settings.logFolder.value, elevationFolder: settings.elevationFolder.value,
      rawLog: settings.rawLog.value, kmlServer: settings.kmlServer.value, fastMission: settings.fastMission.value,
    })),
  }
}

/** The settings: what makes and provides it, what injects it, and its key. */
export const [providePreferences, usePreferences, PREFERENCES] = injectable('settings', createPreferences)
