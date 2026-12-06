// A serial port's plain text (Mission Planner's Terminal), and the programming of a Bluetooth module (HC-05, HC-06) with AT
// commands.
import type { BluetoothSetup, ControlOutcome, TerminalState } from '@flight-deck/contract'
import { type ByteStream, chunks, delay } from '@flight-deck/mavlink'
import { DONE, refusal } from './outcomes'
import type { ToolPorts, PortChoice } from './ports'

/** Who hears the terminal. */
export interface TerminalListener {
  /** It was opened or closed. */
  state(state: TerminalState): void
  /** The device said something. */
  data(text: string): void
}

/** The terminal. */
export class Terminal {
  private opened: { stream: ByteStream, release: () => void, port: PortChoice } | null = null

  /**
   * The terminal.
   *
   * @param ports opens the port
   * @param listener who hears it
   */
  constructor(private readonly ports: Pick<ToolPorts, 'open'>, private readonly listener: TerminalListener) {}

  /**
   * Whether it is open, and where.
   *
   * @returns the state
   */
  state(): TerminalState {
    return { path: this.opened?.port.path ?? null }
  }

  /**
   * Opens a port.
   *
   * @param port the port
   * @returns how it went
   */
  async open(port: PortChoice): Promise<ControlOutcome> {
    if (this.opened !== null) {
      return refusal('ports.reason.inUse')
    }
    const opened = await this.ports.open(port)
    if (!opened.ok) {
      return opened
    }
    this.opened = { ...opened, port }
    this.listener.state(this.state())
    void this.follow(opened.stream)

    return DONE
  }

  /**
   * Tells what the device says, until it ends.
   *
   * @param stream the port
   */
  private async follow(stream: ByteStream): Promise<void> {
    const decoder = new TextDecoder()
    try {
      for await (const bytes of chunks(stream)) {
        this.listener.data(decoder.decode(bytes, { stream: true }))
      }
    } catch (error) {
      this.listener.data(`\n${String(error)}\n`)
    }
    this.closed(stream)
  }

  /**
   * A port ended by itself (the device was unplugged).
   *
   * @param stream the port
   */
  private closed(stream: ByteStream): void {
    if (this.opened?.stream === stream) {
      this.close()
    }
  }

  /**
   * Writes text.
   *
   * @param text the text
   * @returns how it went
   */
  async write(text: string): Promise<ControlOutcome> {
    if (this.opened === null) {
      return refusal('terminal.reason.closed')
    }
    try {
      await this.opened.stream.write(new TextEncoder().encode(text))

      return DONE
    } catch (error) {
      return refusal('ports.reason.failed', { why: String(error) })
    }
  }

  /**
   * Closes the port.
   *
   * @returns done
   */
  close(): ControlOutcome {
    this.opened?.release()
    this.opened = null
    this.listener.state(this.state())

    return DONE
  }
}

/** The speeds a module may be at, with the number an HC-06 calls each, in the order they are tried. */
const SPEEDS: readonly (readonly [number, number])[] = [
  [57_600, 7], [38_400, 6], [9600, 4], [19_200, 5], [115_200, 8], [1200, 1], [2400, 2], [4800, 3],
]

/** A module's name. */
const NAME = /^[\w -]{1,20}$/u

/** A module's PIN. */
const PIN = /^\d{4}$/u

/**
 * The commands that set a module up: the HC-05's and the HC-06's of each, of which it takes its own.
 *
 * @param setup the settings
 * @returns the commands
 */
export function bluetoothCommands(setup: BluetoothSetup): string[] {
  const [, code] = SPEEDS.find(([baud]) => baud === setup.moduleBaud)!

  return [
    'AT',
    'AT+VERSION',
    'AT+ROLE=0',
    `AT+NAME=${setup.name}`,
    `AT+NAME${setup.name}`,
    `AT+PSWD=${setup.pin}`,
    `AT+PIN${setup.pin}`,
    `AT+BAUD=${setup.moduleBaud},0,0`,
    `AT+UART=${setup.moduleBaud},0,0`,
    `AT+BAUD${code}`,
    'AT+RESET',
  ]
}

/**
 * Whether settings are ones a module takes.
 *
 * @param setup the settings
 * @returns true when they are
 */
function settable(setup: BluetoothSetup): boolean {
  return NAME.test(setup.name) && PIN.test(setup.pin) && SPEEDS.some(([baud]) => baud === setup.moduleBaud)
}

/** The programming of Bluetooth modules. */
export class Bluetooth {
  private heard = ''

  /**
   * The programming.
   *
   * @param ports opens the port
   * @param wait how long a module is given for each command (ms)
   */
  constructor(private readonly ports: Pick<ToolPorts, 'open'>, private readonly wait = 1100) {}

  /**
   * Says a command and waits. The HC-06 takes what comes in one go, without a line's end; the HC-05 wants one, a moment after.
   *
   * @param stream the port
   * @param command the command
   */
  private async say(stream: ByteStream, command: string): Promise<void> {
    await stream.write(new TextEncoder().encode(command))
    await delay(this.wait)
    await stream.write(new TextEncoder().encode('\r\n'))
    await delay(this.wait / 5)
  }

  /**
   * Collects what the module says.
   *
   * @param stream the port
   */
  private async listen(stream: ByteStream): Promise<void> {
    try {
      for await (const bytes of chunks(stream)) {
        this.heard += new TextDecoder('latin1').decode(bytes)
      }
    } catch {
      // The port failed: the module is silent from here on.
    }
  }

  /**
   * Programs the module if it answers at a speed.
   *
   * @param baud the speed
   * @param setup the settings
   * @returns the outcome, or null when it did not answer
   */
  private async at(baud: number, setup: BluetoothSetup): Promise<ControlOutcome | null> {
    const opened = await this.ports.open({ path: setup.path, baud })
    if (!opened.ok) {
      return opened
    }
    this.heard = ''
    void this.listen(opened.stream)

    try {
      await this.say(opened.stream, 'AT')

      return this.heard.includes('OK') ? await this.program(opened.stream, setup) : null
    } catch (error) {
      return refusal('ports.reason.failed', { why: String(error) })
    } finally {
      opened.release()
    }
  }

  /**
   * Says the commands.
   *
   * @param stream the port
   * @param setup the settings
   * @returns done when the module took the name, which every kind of module answers
   */
  private async program(stream: ByteStream, setup: BluetoothSetup): Promise<ControlOutcome> {
    this.heard = ''

    for (const command of bluetoothCommands(setup)) {
      // eslint-disable-next-line no-await-in-loop -- one command after the other
      await this.say(stream, command)
    }

    return this.heard.includes('OK') ? DONE : refusal('bluetooth.reason.refused')
  }

  /**
   * Finds the module's speed and programs it.
   *
   * @param setup the settings
   * @returns how it went
   */
  async setUp(setup: BluetoothSetup): Promise<ControlOutcome> {
    if (!settable(setup)) {
      return refusal('bluetooth.reason.settings')
    }

    for (const [baud] of SPEEDS) {
      // eslint-disable-next-line no-await-in-loop -- one speed after the other
      const outcome = await this.at(baud, setup)
      if (outcome !== null) {
        return outcome
      }
    }

    return refusal('bluetooth.reason.silent')
  }
}
