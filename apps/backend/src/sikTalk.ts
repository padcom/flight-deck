// Talking to a SiK telemetry radio in its command mode: one command at a time, and what it answers.
import { type ByteStream, chunks, delay } from '@flight-deck/mavlink'

/** How long the radio is waited for (ms). */
export interface SikWaits {
  /** The silence before and after `+++` (the radio wants a second). */
  guard: number
  /** The silence that ends the answer of the radio here. */
  quiet: number
  /** The silence that ends the answer of the radio at the other end. */
  remoteQuiet: number
  /** How long an answer may take to begin. */
  limit: number
}

/** The waits of a real radio. */
export const SIK_WAITS: SikWaits = { guard: 1200, quiet: 400, remoteQuiet: 1200, limit: 3000 }

/** How often it looks at what came (ms). */
const LOOK_MS = 5

/** An answer that is over: a line that says OK or ERROR. */
const OVER = /^(?:OK|ERROR.*)\r?$/mu

/** A conversation with a radio. */
export class SikTalk {
  private heard = ''
  private lastAt = 0

  /**
   * A conversation.
   *
   * @param stream the radio's port
   * @param waits how long it is waited for
   */
  constructor(private readonly stream: ByteStream, private readonly waits: SikWaits) {
    void this.listen()
  }

  /** Collects what the radio says. */
  private async listen(): Promise<void> {
    const decoder = new TextDecoder('latin1')
    try {
      for await (const bytes of chunks(this.stream)) {
        this.heard += decoder.decode(bytes)
        this.lastAt = Date.now()
      }
    } catch {
      // The port failed: the radio is silent from here on, which every command says by itself.
    }
  }

  /**
   * Enters the command mode.
   *
   * @returns the radio's version, or null when nothing like a radio answered
   */
  async enter(): Promise<string | null> {
    await delay(this.waits.guard)
    await this.stream.write(new TextEncoder().encode('+++'))
    await delay(this.waits.guard)
    // It may have been in the command mode already: then the pluses are the start of a wrong command, which this ends.
    await this.ask('')
    await this.ask('AT&T')
    const version = await this.ask('ATI')

    return /\son\s|SiK|RFD/u.test(version) ? version : null
  }

  /**
   * Says a command.
   *
   * @param command the command
   * @returns what was answered, without the command's own echo
   */
  async ask(command: string): Promise<string> {
    this.heard = ''
    const start = Date.now()
    this.lastAt = start
    await this.stream.write(new TextEncoder().encode(`${command}\r\n`))
    const quiet = command.startsWith('RT') ? this.waits.remoteQuiet : this.waits.quiet

    while (!this.over(command, start, quiet)) {
      // eslint-disable-next-line no-await-in-loop -- it waits for the answer
      await delay(LOOK_MS)
    }

    return this.answer(command)
  }

  /**
   * What was heard, without the command's echo.
   *
   * @param command the command
   * @returns the answer
   */
  private answer(command: string): string {
    return this.heard.split(/\r?\n|\r/u).map(line => line.trim()).filter(line => line !== '' && line !== command).join('\n')
  }

  /**
   * Whether the answer is over.
   *
   * @param command the command
   * @param start when it was said
   * @param quiet the silence that ends it
   * @returns true when it is
   */
  private over(command: string, start: number, quiet: number): boolean {
    const now = Date.now()
    if (this.answer(command) === '') {
      return now - start > (command === '' ? quiet : this.waits.limit)
    }

    return OVER.test(this.answer(command)) || now - this.lastAt > quiet
  }

  /**
   * Says a command whose answer is OK.
   *
   * @param command the command
   * @returns whether it was
   */
  async ok(command: string): Promise<boolean> {
    return /^OK$/mu.test(await this.ask(command))
  }

  /**
   * Says a command that nothing answers (the radio restarts, or leaves the command mode).
   *
   * @param command the command
   */
  async tell(command: string): Promise<void> {
    await this.stream.write(new TextEncoder().encode(`${command}\r\n`))
    await delay(this.waits.quiet)
  }
}
