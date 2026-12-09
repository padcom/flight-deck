// How things are said: the recordings, and the computer's own voice for words that have none.
import type { Playing, Speech } from './queue'

/** The computer's voices that are the most like the recordings'. */
const LIKE_OURS = /Samantha|Zira|Jenny|Aria|Female/u

/** What is said where nothing can be. */
const SILENCE: Playing = { done: Promise.resolve(), stop: () => { /* nothing is said */ } }

/**
 * Reads a recording.
 *
 * @param sound what sounds
 * @param name the recording's name, after its language's
 * @returns it
 */
async function readClip(sound: AudioContext, name: string): Promise<AudioBuffer> {
  const answer = await fetch(`voice/${name}.opus`)

  return sound.decodeAudioData(await answer.arrayBuffer())
}

/**
 * Plays a recording.
 *
 * @param sound what sounds
 * @param volume how loud (0 to 1)
 * @param clip the recording, as it is read
 * @returns what is played
 */
function playClip(sound: AudioContext, volume: number, clip: Promise<AudioBuffer>): Playing {
  const [source, loudness] = [sound.createBufferSource(), sound.createGain()]
  let stopped = false
  loudness.gain.value = volume
  source.connect(loudness).connect(sound.destination)

  const play = async (): Promise<void> => {
    source.buffer = await clip

    if (stopped) {
      return
    }
    const over = new Promise(resolve => {
      source.addEventListener('ended', resolve, { once: true })
    })
    source.start()
    await over
  }

  return {
    done: play(),
    stop: () => {
      stopped = true
      source.disconnect()
    },
  }
}

/**
 * The computer's voices.
 *
 * @returns them, none where it can't speak
 */
const voicesNow = (): SpeechSynthesisVoice[] => globalThis.speechSynthesis?.getVoices() ?? []

/**
 * Reads words in the computer's own voice; a computer without one of the language says nothing.
 *
 * @param words the words
 * @param language their language
 * @param volume how loud (0 to 1)
 * @returns what is said
 */
function readOut(words: string, language: string, volume: number): Playing {
  const ours = voicesNow().filter(({ lang, localService }) => localService && lang.startsWith(language))
  const voice = ours.find(({ name }) => LIKE_OURS.test(name)) ?? ours[0]
  if (voice === undefined) {
    return SILENCE
  }
  const speech = Object.assign(new SpeechSynthesisUtterance(words), { voice, volume, lang: voice.lang })
  let over = false
  const done = new Promise<void>(resolve => {
    const end = (): void => {
      over = true
      resolve()
    }
    speech.addEventListener('end', end)
    speech.addEventListener('error', end)
  })
  speechSynthesis.speak(speech)

  return {
    done,
    // Once it is over, what is read out is something else.
    stop: () => {
      if (!over) {
        over = true
        speechSynthesis.cancel()
      }
    },
  }
}

/**
 * What says things aloud.
 *
 * @param volume how loud (0 to 1)
 * @returns says one
 */
export function createSound(volume: () => number): (speech: Speech) => Playing {
  let sound: AudioContext | null = null
  const read = new Map<string, Promise<AudioBuffer>>()
  // The computer's voices are there only a while after they are first asked for.
  voicesNow()

  const played = (clip: string): Playing => {
    sound ??= new AudioContext()
    const buffer = read.get(clip) ?? readClip(sound, clip)
    read.set(clip, buffer)

    return playClip(sound, volume(), buffer)
  }

  if (!('AudioContext' in globalThis)) {
    return () => SILENCE
  }

  return ({ clip, words, language }) => (clip === null ? readOut(words, language, volume()) : played(`${language}/${clip}`))
}
