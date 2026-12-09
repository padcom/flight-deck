// The voice: says the messages of messages.json as they are due, those the settings have on. How to add one:
// tools/voice/README.md.
import { useIntervalFn } from '@vueuse/core'
import { type Ref, watch } from 'vue'
import type { VehicleMessage } from '@flight-deck/contract'
import type { FlightContext } from '../commands'
import type { Preferences } from '../preferences'
import { warner } from '../flight/warnings'
import { type Message, type Messages, clipFor } from './clips'
import list from './messages.json'
import { type Queue, type Speech, createQueue } from './queue'
import { type Look, type Saying, createLooker } from './sayings'
import { createSound } from './sound'

/** The messages there are. */
export const MESSAGES = list as Messages

/** The settings that are yes or no. */
type Switch = { [N in keyof Preferences]: Preferences[N]['value'] extends boolean ? N : never }[keyof Preferences]

/** The setting that switches each kind of message; the kinds it hasn't are always on (or have a limit instead). */
const SWITCHES: Readonly<Record<string, Switch>> = {
  mode: 'voiceModes',
  waypoint: 'voiceWaypoints',
  arming: 'voiceArming',
  link: 'voiceLink',
  vehicle: 'voiceMessages',
  warning: 'voiceWarnings',
}

/** The vehicle's messages at least this severe are read out (MAV_SEVERITY, a warning). */
const SEVERE = 4

/** Those that say why it doesn't arm are not. */
const UNSAID = /^PreArm:/u

/** What a vehicle's message is said with: how it is recognised. */
const HEARD = Object.entries(MESSAGES)
  .flatMap(([id, { hears }]) => (hears === undefined ? [] : [{ id, pattern: new RegExp(hears, 'iu') }]))

/** Those said when something is so in the vehicle. */
const CONDITIONS = Object.entries(MESSAGES)
  .flatMap(([id, message]) => (message.when === undefined ? [] : [{ ...message.when, text: id }]))

/**
 * The spoken message for a vehicle's.
 *
 * @param text the vehicle's
 * @returns the message and its value, or undefined when there is none
 */
export function heardIn(text: string): Saying | undefined {
  return HEARD.flatMap(({ id, pattern }) => {
    const found = pattern.exec(text)

    return found === null ? [] : [{ id, value: found[1] ?? '' }]
  })[0]
}

/** The voice. */
export interface Voice {
  /** Says a message. */
  say(saying: Saying): void
  /** Reads words out, in the computer's own voice. */
  read(words: string, kind: string): void
}

/**
 * Whether a kind of message is to be said.
 *
 * @param settings the settings
 * @param kind the kind
 * @param armed whether the motors are armed
 * @returns true when it is
 */
function isWanted(settings: Preferences, kind: string, armed: boolean): boolean {
  const name = SWITCHES[kind]
  const heard = [!settings.voiceArmedOnly.value, kind === 'arming', armed].some(Boolean)

  return [settings.voice.value, heard, name === undefined || settings[name].value].every(Boolean)
}

/**
 * The language of the vehicle's own words, which are English.
 *
 * @param language the language the voice speaks
 * @returns that if it is English, else the American
 */
const englishIn = (language: string): string => (language.startsWith('en') ? language : 'en')

/**
 * The voice.
 *
 * @param settings the settings
 * @param armed whether the motors are armed
 * @param language the language it speaks
 * @param queue what says things
 * @returns the voice
 */
export function createVoice(
  settings: Preferences,
  armed: () => boolean,
  language: Readonly<Ref<string>>,
  queue: Queue = createQueue(createSound(() => settings.voiceVolume.value / 100)),
): Voice {
  const take = (kind: string, speech: Omit<Speech, 'language'>): void => {
    if (isWanted(settings, kind, armed())) {
      queue.say({ ...speech, language: speech.clip === null && kind === 'vehicle' ? englishIn(language.value) : language.value })
    }
  }
  const speak = (id: string, message: Message, value: string | number): void => {
    const clip = clipFor(id, message, value)

    if (clip !== null) {
      take(message.kind, { id, clip, urgent: message.urgent === true, words: message.words.replace('{value}', String(value)) })
    }
  }
  watch([settings.voice, language], () => {
    queue.hush()

    if (settings.voice.value) {
      queue.say({ id: 'voiceOn', clip: 'voiceOn', urgent: true, words: MESSAGES.voiceOn!.words, language: language.value })
    }
  })

  return {
    say: ({ id, value = '' }) => speak(id, MESSAGES[id]!, value),
    read: (words, kind) => take(kind, { id: `${kind}.${words}`, clip: null, urgent: true, words }),
  }
}

/**
 * Says a vehicle's message: as it was recorded, or read out when it is severe.
 *
 * @param voice the voice
 * @param message the message
 */
function sayMessage(voice: Voice, message: VehicleMessage): void {
  const { text, severity } = message
  if (UNSAID.test(text)) {
    return
  }
  const heard = heardIn(text)

  if (heard !== undefined) {
    voice.say(heard)
  } else if (severity <= SEVERE) {
    voice.read(text, 'vehicle')
  }
}

/**
 * Looks at the vehicle.
 *
 * @param ctx the context
 * @param homeward the alarm on the way home
 * @returns the look
 */
function lookAt(ctx: FlightContext, homeward: string): Look {
  const { settings, units } = ctx.preferences

  return {
    now: Date.now(), system: ctx.vehicle.selected.value, state: ctx.vehicle.state.value, link: ctx.vehicle.link.value,
    compass: ctx.calibration.compass.value.phase, homeward, units: units.value,
    limits: {
      battery: settings.voiceBattery.value, altitude: settings.voiceAltitude.value, status: settings.voiceStatus.value,
      groundspeed: settings.voiceGroundspeed.value, airspeed: settings.voiceAirspeed.value,
    },
  }
}

/**
 * Follows the vehicle, and says what is due.
 *
 * @param ctx the context
 * @param homeward the alarm on the way home ('' for none)
 * @param voice the voice
 */
export function followVoice(ctx: FlightContext, homeward: Readonly<Ref<string>>, voice: Voice): void {
  const { vehicle, calibration } = ctx
  const looker = createLooker()
  const warn = warner(({ text }) => voice.say({ id: text }))
  const look = (): void => {
    looker(lookAt(ctx, homeward.value)).forEach(voice.say)
    warn(CONDITIONS, vehicle.state.value)
  }
  useIntervalFn(look, 1000)
  watch([vehicle.state, vehicle.link, vehicle.selected, calibration.compass, homeward], look, { immediate: true })

  // The messages that came since the last time; those of a vehicle just selected were there before.
  let heard = Date.now()
  watch(vehicle.messages, messages => {
    const since = heard
    heard = Math.max(since, messages.at(-1)?.at ?? 0)
    messages.filter(({ at }) => at > since).forEach(message => sayMessage(voice, message))
  })
}

