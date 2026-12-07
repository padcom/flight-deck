// The variometer (Mission Planner's): beeps that say how fast the vehicle climbs or sinks.
import { type MaybeRefOrGetter, onScopeDispose, toValue, watch } from 'vue'

/** A beep. */
export interface Beep {
  /** How high (Hz). */
  hz: number
  /** How long (ms), and how long nothing follows. */
  ms: number
  /**
   *
   */
  rest: number
}

/** What is hardly a climb (m/s). */
const STILL = 0.3

/** The beep of a vehicle that neither climbs nor sinks, and how much higher it is for each m/s (Hz). */
const [MIDDLE, PER_SPEED] = [700, 30]

/** How long it is before it is looked again, without a beep (ms). */
const LOOK_MS = 100

/** How loud it is (0 to 1). */
const LOUD = 0.15

/**
 * The beep of a climb.
 *
 * @param climb how fast it climbs (m/s; below 0: sinks)
 * @returns the beep, or null for none
 */
export function beepOf(climb: number): Beep | null {
  if (Math.abs(climb) <= STILL) {
    return null
  }
  const hz = Math.min(2000, Math.max(150, MIDDLE + climb * PER_SPEED))

  return climb > 0 ? { hz, ms: Math.max(60, 300 - climb * 5), rest: 20 } : { hz: hz - 50, ms: 600, rest: 0 }
}

/**
 * Beeps once.
 *
 * @param sound what sounds
 * @param beep the beep
 */
function sounded(sound: AudioContext, beep: Beep): void {
  const [tone, volume] = [sound.createOscillator(), sound.createGain()]
  volume.gain.value = LOUD
  tone.frequency.value = beep.hz
  tone.connect(volume).connect(sound.destination)
  tone.start()
  tone.stop(sound.currentTime + beep.ms / 1000)
}

/**
 * Beeps while it is on.
 *
 * @param on whether it is
 * @param climb how fast the vehicle climbs (m/s); null when that isn't known
 * @returns stops it
 */
export function followVario(on: MaybeRefOrGetter<boolean>, climb: MaybeRefOrGetter<number | null>): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let sound: AudioContext | null = null
  const once = (beep: Beep): number => {
    sound ??= new AudioContext()
    sounded(sound, beep)

    return beep.ms + beep.rest
  }
  const round = (): void => {
    const beep = beepOf(toValue(climb) ?? 0)
    timer = setTimeout(round, beep === null ? LOOK_MS : once(beep))
  }
  const stop = watch(() => toValue(on), now => {
    clearTimeout(timer)

    if (now) {
      round()
    }
  }, { immediate: true })
  const end = (): void => {
    stop()
    clearTimeout(timer)
    void sound?.close()
  }
  onScopeDispose(end, true)

  return end
}
