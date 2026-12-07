// Plays a recording of a link (a tlog) as if it were one: what the vehicle said then is heard now, at a speed of the user's. What
// is sent to it goes nowhere.
import type { ControlOutcome, ReplayState } from '@flight-deck/contract'
import { type ByteStream, MemoryStream, TlogFile, TlogPlayer, TlogReader, type TlogSource } from '@flight-deck/mavlink'
import { DONE, refusal } from './outcomes'

/** How often it is told where it is (ms). */
const TELL_MS = 250

/** A speed at which nothing moves. */
const STILL = 1e-9

/** The fastest it plays. */
const FASTEST = 100

/** A file in memory. */
class BytesSource implements TlogSource {
  private at = 0

  /**
   * A file.
   *
   * @param data what it holds
   */
  constructor(private readonly data: Uint8Array) {}

  /**
   * The next bytes.
   *
   * @param n how many at most
   * @returns them, or null at the end
   */
  read(n: number): Promise<Uint8Array | null> {
    const part = this.data.slice(this.at, this.at + n)
    this.at += part.length

    return Promise.resolve(part.length === 0 ? null : part)
  }

  /**
   * Goes to a place.
   *
   * @param position the place
   * @returns when it is there
   */
  seek(position: number): Promise<void> {
    this.at = position

    return Promise.resolve()
  }

  /**
   * Closes it.
   *
   * @returns when it is
   */
  close(): Promise<void> {
    return Promise.resolve()
  }
}

/** A recording that is played into a stream. */
class Playing {
  private readonly player: TlogPlayer
  private readonly stopper = new AbortController()
  private readonly far: MemoryStream
  private readonly timer: ReturnType<typeof setInterval>
  private position = 0
  private speed = 1
  private again: (() => void) | null = null
  /** The end that is listened to. */
  readonly near: ByteStream

  /**
   * Begins to play.
   *
   * @param name the recording's name
   * @param file the recording
   * @param tell hears where it is, and null once it is over
   */
  constructor(
    private readonly name: string, private readonly file: TlogFile, private readonly tell: (state: ReplayState | null) => void,
  ) {
    const [near, far] = MemoryStream.pair()
    this.near = {
      read: () => near.read(), write: () => Promise.resolve(), close: () => {
        this.stop()
        near.close()
      },
    }
    this.far = far
    this.player = new TlogPlayer(file)
    this.timer = setInterval(() => this.say(), TELL_MS)
    void this.run()
  }

  /**
   * Plays at a speed.
   *
   * @param speed the speed (0 pauses)
   */
  play(speed: number): void {
    this.speed = Math.min(FASTEST, Math.max(0, speed))
    this.player.setSpeed(this.speed || STILL)
    this.say()
  }

  /**
   * Goes to a place.
   *
   * @param position the place (s)
   */
  seek(position: number): void {
    this.position = Math.min(this.file.duration / 1e6, Math.max(0, position))
    this.player.seek(Math.round(this.position * 1e6))
    this.again?.()
    this.say()
  }

  /** Says where it is. */
  private say(): void {
    this.tell({ name: this.name, position: this.position, duration: this.file.duration / 1e6, speed: this.speed })
  }

  /** Ends it. */
  private stop(): void {
    clearInterval(this.timer)
    this.stopper.abort()
    this.again?.()
    this.tell(null)
  }

  /** Plays until it is ended: at the end of the recording it waits to be sent back. */
  private async run(): Promise<void> {
    const { signal } = this.stopper
    while (!signal.aborted) {
      const turned = new Promise<void>(resolve => {
        this.again = resolve
      })
      // eslint-disable-next-line no-await-in-loop -- one time through after another
      await this.player.play(entry => {
        this.position = entry.positionUs / 1e6
        void this.far.write(entry.frame)
      }, signal)
      // eslint-disable-next-line no-await-in-loop -- one time through after another
      await turned
    }
  }
}

/** The recording that is to be played. */
export class Replay {
  private loaded: { name: string, data: Uint8Array } | null = null
  private playing: Playing | null = null

  /**
   * A player.
   *
   * @param tell hears where the recording is, and null once it is over
   */
  constructor(private readonly tell: (state: ReplayState | null) => void) {}

  /**
   * Takes a recording.
   *
   * @param name its name
   * @param data what it holds
   * @returns done, or why not
   */
  async load(name: string, data: Uint8Array): Promise<ControlOutcome> {
    const file = await Replay.scanned(name, data)
    if (file.count === 0) {
      return refusal('logs.reason.notLog', { name })
    }
    this.loaded = { name, data }

    return DONE
  }

  /**
   * The stream of the recording taken last, which begins to play.
   *
   * @returns the stream
   */
  async open(): Promise<ByteStream> {
    if (this.loaded === null) {
      throw new Error('There is no recording to play')
    }
    const { name, data } = this.loaded
    const file = await Replay.scanned(name, data)
    const playing = new Playing(name, file, state => {
      this.playing = state === null ? null : this.playing
      this.tell(state)
    })
    this.playing = playing

    return playing.near
  }

  /**
   * Plays at a speed.
   *
   * @param speed the speed (0 pauses)
   * @returns done, or why not
   */
  play(speed: number): ControlOutcome {
    return this.with(playing => playing.play(speed))
  }

  /**
   * Goes to a place.
   *
   * @param position the place (s)
   * @returns done, or why not
   */
  seek(position: number): ControlOutcome {
    return this.with(playing => playing.seek(position))
  }

  /**
   * A recording, looked through.
   *
   * @param name its name
   * @param data what it holds
   * @returns the recording
   */
  private static async scanned(name: string, data: Uint8Array): Promise<TlogFile> {
    const file = new TlogFile(name, new BytesSource(data), new TlogReader())
    await file.scan()

    return file
  }

  /**
   * Does something with the recording that is played.
   *
   * @param work what
   * @returns done, or that none is played
   */
  private with(work: (playing: Playing) => void): ControlOutcome {
    if (this.playing === null) {
      return refusal('replay.reason.none')
    }
    work(this.playing)

    return DONE
  }
}
