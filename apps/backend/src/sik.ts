// Setting up SiK telemetry radios (Mission Planner's Sik Radio): the radio on a serial port, and the one it talks to, through it.
// New settings are all tried first, the far radio's before this one's, and kept (written to the radios' memory) only once both
// took every one: a setting that is refused leaves both radios as they were.
import type {
  ControlOutcome, SikResult, SikSave, SikSetting, SikSettings, SikSide, SikSignal, VehicleState,
} from '@flight-deck/contract'
import { DONE, refusal } from './outcomes'
import { type OpenedPort, type PortChoice, type ToolPorts, vehiclePort } from './ports'
import { settingsOf, withRanges } from './sikSettings'
import { SIK_WAITS, SikTalk, type SikWaits } from './sikTalk'

/** A refusal. */
type Refused = Extract<ControlOutcome, { ok: false }>

/** A radio: this one (its commands begin with AT), or the far one (RT). */
type End = 'AT' | 'RT'

/** The most settings a radio has. */
const MOST = 64

/**
 * What the settings of an RFD radio can be. Its newer firmware lists that setting by setting.
 *
 * @param talk the conversation
 * @param end which radio
 * @returns the settings, with that
 */
async function rangesOf(talk: SikTalk, end: End): Promise<SikSetting[]> {
  const lines: string[] = []

  for (let i = 0; i < MOST; i += 1) {
    // eslint-disable-next-line no-await-in-loop -- one command at a time
    const line = await talk.ask(`${end}I10:${i}`)
    if (!line.includes('=')) {
      break
    }
    lines.push(line)
  }

  return settingsOf(lines.length > 0 ? lines.join('\n') : await talk.ask(`${end}I5?`))
}

/**
 * The key a radio encrypts with.
 *
 * @param talk the conversation
 * @param end which radio
 * @param settings its settings
 * @returns the key, or none
 */
async function keyOf(talk: SikTalk, end: End, settings: readonly SikSetting[]): Promise<{ key?: string }> {
  const encrypts = settings.some(({ name, value }) => name === 'ENCRYPTION_LEVEL' && value > 0)
  const said = encrypts ? await talk.ask(`${end}&E?`) : ''
  const found = /(?:^|\s)(?<key>(?:[0-9A-F]{32}){1,2})$/iu.exec(said)

  return found === null ? {} : { key: found.groups!.key! }
}

/**
 * A radio's settings.
 *
 * @param talk the conversation
 * @param end which radio
 * @returns its version and settings, or null when it did not answer
 */
async function sideOf(talk: SikTalk, end: End): Promise<SikSide | null> {
  const version = await talk.ask(`${end}I`)
  const answers = /^(?!.*ERROR)./u.test(version)
  const settings = answers ? settingsOf(await talk.ask(`${end}I5`)) : []

  if (settings.length === 0) {
    return null
  }
  const ranges = version.includes('RFD') ? await rangesOf(talk, end) : []

  return { version, settings: withRanges(settings, ranges), ...await keyOf(talk, end, settings) }
}

/**
 * Says commands, each of which must be answered OK.
 *
 * @param talk the conversation
 * @param commands the commands
 * @returns the first that was not, or null when all were
 */
async function firstRefused(talk: SikTalk, commands: readonly string[]): Promise<string | null> {
  for (const command of commands) {
    // eslint-disable-next-line no-await-in-loop -- one command at a time
    if (!await talk.ok(command)) {
      return command
    }
  }

  return null
}

/**
 * Whether a setting's number and value are ones a command can say.
 *
 * @param setting the setting
 * @param setting."0" its number
 * @param setting."1" its value
 * @returns true when they are
 */
function plain([id, value]: [string, number]): boolean {
  return /^[A-Z]?\d{1,2}$/u.test(id) && id !== '0' && Number.isInteger(value)
}

/**
 * The commands that set a radio's settings.
 *
 * @param end which radio
 * @param settings the settings, by number
 * @returns the commands
 */
function settersOf(end: End, settings: SikSettings): string[] {
  return Object.entries(settings).filter(entry => plain(entry))
    .map(([id, value]) => `${end}${id.replace(/^(?=\d)/u, 'S')}=${value}`)
}

/**
 * Why a radio did not keep its settings.
 *
 * @param end the radio
 * @param ends the radios that were to
 * @returns the refusal
 */
function notKept(end: End, ends: readonly End[]): ControlOutcome {
  return refusal(end !== ends[0] ? 'sik.reason.half' : 'sik.reason.notKept')
}

/**
 * Keeps what the radios were told, the far one first, which is out of reach once this one restarts. Both restart.
 *
 * @param talk the conversation
 * @param ends the radios
 * @returns how it went
 */
async function keep(talk: SikTalk, ends: readonly End[]): Promise<ControlOutcome> {
  for (const end of ends) {
    // eslint-disable-next-line no-await-in-loop -- one radio after the other
    if (!await talk.ok(`${end}&W`)) {
      return notKept(end, ends)
    }
    // eslint-disable-next-line no-await-in-loop -- one radio after the other
    await talk.tell(`${end}Z`)
  }

  return DONE
}

/** The signal and the noise, here and there, in what ATI7 answers. */
const SIGNAL = /RSSI:\s*(?<l>\d+)\/(?<r>\d+)\s+L\/R noise:\s*(?<ln>\d+)\/(?<rn>\d+)/u

/**
 * How well the radios hear.
 *
 * @param text what ATI7 answered
 * @returns the signal here and there, and the noise; undefined when it doesn't say
 */
export function signalOf(text: string): SikSignal['values'] {
  const { l, r, ln, rn } = SIGNAL.exec(text)?.groups ?? {}

  return l === undefined ? undefined : [Number(l), Number(r), Number(ln), Number(rn)]
}

/** The radios' setup. */
export class Sik {
  /** Whether it is asked how well the radios hear. */
  private watching = false

  /**
   * The setup.
   *
   * @param ports opens the radio's port
   * @param vehicle what is known of the vehicle
   * @param waits how long the radio is waited for
   * @param tell hears how well the radios hear
   */
  constructor(
    private readonly ports: Pick<ToolPorts, 'open'>,
    private readonly vehicle: () => VehicleState,
    private readonly waits: SikWaits = SIK_WAITS,
    private readonly tell: (signal: SikSignal) => void = () => undefined,
  ) {}

  /**
   * Opens a port, unless it is the vehicle's and it is armed.
   *
   * @param port the port
   * @returns the port, or why not
   */
  private open(port: PortChoice): Promise<OpenedPort> {
    return vehiclePort(port.path) !== null && this.armed()
      ? Promise.resolve(refusal('sik.reason.armed') as Refused)
      : this.ports.open(port)
  }

  /**
   * Opens the port, enters the radio's command mode, does something there and closes the port.
   *
   * @param port the port
   * @param work what is done
   * @returns what it gave, or why it could not be
   */
  private async during<T>(port: PortChoice, work: (talk: SikTalk) => Promise<T>): Promise<T | Refused> {
    const opened = await this.open(port)
    if (!opened.ok) {
      return opened
    }
    try {
      const talk = new SikTalk(opened.stream, this.waits)
      const version = await talk.enter()

      return version === null ? refusal('sik.reason.noRadio') as Refused : await work(talk)
    } catch (error) {
      return refusal('ports.reason.failed', { why: String(error) }) as Refused
    } finally {
      opened.release()
    }
  }

  /**
   * Whether the vehicle is armed.
   *
   * @returns true when it is
   */
  private armed(): boolean {
    return this.vehicle().heartbeat?.armed === true
  }

  /**
   * Begins asking how well the radios hear, again and again.
   *
   * @param port the port
   * @returns whether the radio answers
   */
  watch(port: PortChoice): Promise<ControlOutcome> {
    return new Promise(resolve => {
      const look = async (): Promise<void> => {
        const outcome = await this.during<ControlOutcome>(port, async talk => {
          this.watching = true
          this.tell({ on: true })
          resolve(DONE)
          await this.ask(talk)

          return DONE
        })
        this.watching = false
        this.tell({ on: false })
        resolve(outcome)
      }
      void look()
    })
  }

  /**
   * Asks until it is told to stop.
   *
   * @param talk the conversation
   */
  private async ask(talk: SikTalk): Promise<void> {
    while (this.watching) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      const values = signalOf(await talk.ask('ATI7'))
      this.tell(values === undefined ? { on: true } : { on: true, values })
    }
    await talk.tell('ATO')
  }

  /**
   * Asks no more.
   *
   * @returns that it is done
   */
  unwatch(): ControlOutcome {
    this.watching = false

    return DONE
  }

  /**
   * Reads both radios' settings.
   *
   * @param port the port
   * @returns them, or why not
   */
  load(port: PortChoice): Promise<SikResult> {
    return this.during(port, async (talk): Promise<SikResult> => {
      const local = await sideOf(talk, 'AT')
      const remote = local === null ? null : await sideOf(talk, 'RT')
      const signal = await talk.ask('ATI7')
      await talk.tell('ATO')

      return local === null ? refusal('sik.reason.noRadio') as Refused : { ok: true, local, remote, signal }
    })
  }

  /**
   * Tries commands on the radios, and keeps what they did once all were taken.
   *
   * @param port the port
   * @param commands the commands, by radio
   * @returns how it went
   */
  private change(port: PortChoice, commands: { end: End, commands: string[] }[]): Promise<ControlOutcome> {
    if (this.armed()) {
      return Promise.resolve(refusal('sik.reason.armed'))
    }
    const used = commands.filter(c => c.commands.length > 0)

    return this.during<ControlOutcome>(port, async talk => {
      const refused = await firstRefused(talk, used.flatMap(c => c.commands))
      if (refused === null) {
        return keep(talk, used.map(c => c.end))
      }
      // Forgotten: a radio that restarts has the settings it kept.
      await talk.tell('RTZ')
      await talk.tell('ATZ')

      return refusal('sik.reason.refused', { command: refused.replace(/&E=.*/u, '&E') })
    })
  }

  /**
   * Writes settings to the radios; they restart.
   *
   * @param save the port, and the settings of each
   * @returns how it went
   */
  save(save: SikSave): Promise<ControlOutcome> {
    return this.change(save, [
      { end: 'RT', commands: settersOf('RT', save.remote) }, { end: 'AT', commands: settersOf('AT', save.local) },
    ])
  }

  /**
   * Gives the radios their factory settings; they restart.
   *
   * @param what the port, and whether the far radio is reset too
   * @returns how it went
   */
  reset(what: PortChoice & { remote: boolean }): Promise<ControlOutcome> {
    return this.change(what, [{ end: 'RT', commands: what.remote ? ['RT&F'] : [] }, { end: 'AT', commands: ['AT&F'] }])
  }

  /**
   * Gives the radios the key they encrypt with; they restart.
   *
   * @param what the port, whether the far radio is given it too, and the key
   * @returns how it went
   */
  key(what: PortChoice & { remote: boolean, key: string }): Promise<ControlOutcome> {
    const key = what.key.toUpperCase()
    if (!/^(?:[0-9A-F]{32}){1,2}$/u.test(key)) {
      return Promise.resolve(refusal('sik.reason.key'))
    }

    return this.change(what, [
      { end: 'RT', commands: what.remote ? [`RT&E=${key}`] : [] }, { end: 'AT', commands: [`AT&E=${key}`] },
    ])
  }

  /**
   * Has a radio put out what its RC output is now whenever it hears nothing; it restarts.
   *
   * @param what the port, and whether it is the far radio
   * @returns how it went
   */
  failsafe(what: PortChoice & { remote: boolean }): Promise<ControlOutcome> {
    const end = what.remote ? 'RT' : 'AT'

    return this.change(what, [{ end, commands: [`${end}&R`] }])
  }
}
