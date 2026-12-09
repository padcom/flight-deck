// What is to be said, one after another: the urgent first, and it cuts the rest short. A message that waits is replaced by a
// newer one of the same name, and one that waited too long is not said any more.

/** Something to be said. */
export interface Speech {
  /** Its name. */
  id: string
  /** Whether it goes before the others. */
  urgent: boolean
  /** The recording's name, or null when the computer's own voice reads the words. */
  clip: string | null
  /** The words (a recording's, in English). */
  words: string
  /** The language it is said in. */
  language: string
}

/** Something being said. */
export interface Playing {
  /** When it has been said. */
  done: Promise<unknown>
  /** Cuts it short. */
  stop(): void
}

/** What says things. */
export interface Queue {
  /** Says something, when its turn comes. */
  say(speech: Speech): void
  /** Says nothing any more. */
  hush(): void
}

/** How long something that isn't urgent may wait (ms). */
const PATIENCE_MS = 8000

/** How long anything may be said for (ms): a voice that never says it is done does not silence the rest. */
const MOST_MS = 15_000

/** Something that waits. */
interface Waiting extends Speech {
  /** Since when. */
  since: number
}

/**
 * Those that wait, with one more.
 *
 * @param waiting those that wait
 * @param one the new one
 * @returns them, the urgent first
 */
function withOne(waiting: readonly Waiting[], one: Waiting): Waiting[] {
  const others = [...waiting.filter(({ id }) => id !== one.id), one]

  return [...others.filter(({ urgent }) => urgent), ...others.filter(({ urgent }) => !urgent)]
}

/**
 * Waits until something has been said, however that ends.
 *
 * @param playing what is said
 */
async function ended(playing: Playing): Promise<void> {
  const late = new Promise(resolve => {
    setTimeout(resolve, MOST_MS)
  })
  await Promise.race([Promise.allSettled([playing.done]), late])
  playing.stop()
}

/** What is said now. */
interface Now {
  /** What. */
  speech: Speech
  /** How. */
  playing: Playing
}

/** What says things, and those that wait. */
class Line implements Queue {
  readonly #play: (speech: Speech) => Playing

  #waiting: Waiting[] = []

  #now: Now | null = null

  /**
   * Nothing is said yet.
   *
   * @param play says one
   */
  constructor(play: (speech: Speech) => Playing) {
    this.#play = play
  }

  /**
   * Says something, when its turn comes.
   *
   * @param speech what
   */
  say(speech: Speech): void {
    this.#waiting = withOne(this.#waiting, { ...speech, since: Date.now() })

    if (this.#now === null || (speech.urgent && !this.#now.speech.urgent)) {
      this.#cut()
      void this.#run()
    }
  }

  /** Says nothing any more. */
  hush(): void {
    this.#waiting = []
    this.#cut()
  }

  /** Cuts what is said short. */
  #cut(): void {
    const was = this.#now
    this.#now = null
    was?.playing.stop()
  }

  /**
   * Begins the next.
   *
   * @returns it, or null when none waits
   */
  #begin(): Now | null {
    this.#waiting = this.#waiting.filter(({ urgent, since }) => urgent || Date.now() - since < PATIENCE_MS)
    const speech = this.#waiting.shift()
    this.#now = speech === undefined ? null : { speech, playing: this.#play(speech) }

    return this.#now
  }

  /** Says what waits, until none does or it is cut short. */
  async #run(): Promise<void> {
    const mine = this.#begin()
    if (mine === null) {
      return
    }
    await ended(mine.playing)

    if (this.#now === mine) {
      await this.#run()
    }
  }
}

/**
 * What says things.
 *
 * @param play says one
 * @returns it
 */
export function createQueue(play: (speech: Speech) => Playing): Queue {
  return new Line(play)
}
