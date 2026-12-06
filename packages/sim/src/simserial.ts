// SERIAL_CONTROL in the simulated autopilot (see serialcontrol.ts in @flight-deck/vehicle for the protocol), as the
// MAVLink specification has it:
//  - a request for SERIAL_CONTROL_DEV_SHELL goes to a tiny shell: what is typed is echoed back as it comes (a terminal's
//    echo), and a whole line (ended by "\n" or "\r") is run: `echo <words>` says the words, `ver` says
//    "SimulatedAutopilot", an empty line says nothing, and anything else says "<name>: command not found"; each line run
//    ends with the prompt "sim> ";
//  - a request for a serial port (DEV_TELEM1 .. DEV_GPS2, SERIAL0 .. SERIAL9) goes to a loopback plug: what is written
//    comes back;
//  - other devices are not there: nothing is answered;
//  - EXCLUSIVE takes the device; a request without it hands it back (counted in `releases`); `baudrate` other than 0
//    sets its speed;
//  - RESPOND is answered with ONE reply (REPLY, the device, up to 70 bytes of what the device has; none when it has
//    nothing), and with MULTI, with replies until what it has is all sent.
// What a test reads: `requests`, `releases`, `exclusive(device)`, `baudrate(device)`, `biggest` (the most bytes one
// request carried), `flags` (the flags of every request, in order), `baudChanges`; `feed` makes a device say something
// by itself. Faults: `silent` (nothing is answered).
import {
  SerialControl, SerialControlDev, SerialControlFlag, type MavLinkConnection, type MavLinkData, type Received,
} from '@flight-deck/mavlink'

/** The prompt the shell gives after each line. */
export const SIM_SHELL_PROMPT = 'sim> '

/** The most bytes one SERIAL_CONTROL carries. */
const MAX_DATA = 70

/**
 * Sends a message, ignoring a failure (a link that's gone is noticed elsewhere).
 *
 * @param conn the connection
 * @param m the message
 */
async function sendQuietly(conn: MavLinkConnection, m: MavLinkData): Promise<void> {
  try {
    await conn.send(m)
  } catch {
    // the link is gone
  }
}

/**
 * Whether a device id is one the vehicle has.
 *
 * @param id the device
 * @returns true for the shell and the serial ports
 */
function isDevice(id: number): boolean {
  const ranges = [
    [SerialControlDev.DEV_SHELL, SerialControlDev.DEV_SHELL],
    [SerialControlDev.DEV_TELEM1, SerialControlDev.DEV_GPS2],
    [SerialControlDev.SERIAL0, SerialControlDev.SERIAL9],
  ] as const

  return ranges.some(([low, high]) => id >= low && id <= high)
}

/**
 * What the shell says to `line`.
 *
 * @param line the line (trimmed, not empty)
 * @returns what it says
 */
function run(line: string): string {
  const commands: Record<string, () => string> = {
    echo: () => '\r\n',
    ver: () => 'SimulatedAutopilot\r\n',
  }
  const known = commands[line]
  if (known) {
    return known()
  }
  if (line.startsWith('echo ')) {
    return `${line.slice(5)}\r\n`
  }

  return `${line.split(' ')[0]}: command not found\r\n`
}

/** A device of the simulated vehicle: what it has to say, and how it is held. */
class SimDevice {
  /** What it has to say. */
  out: number[] = []
  /** Whether SERIAL_CONTROL holds it. */
  held = false
  /** Its speed (0: never set). */
  baud = 0
  /** The shell's line being typed (its bytes). */
  line: number[] = []

  /**
   * Says `text`.
   *
   * @param text the text
   */
  say(text: string): void {
    this.out.push(...new TextEncoder().encode(text))
  }

  /**
   * What a request writes: typed into the shell, or looped back by a serial port's plug.
   *
   * @param bytes what is written
   * @param shell whether the device is the shell
   */
  write(bytes: number[], shell: boolean): void {
    for (const b of bytes) {
      if (shell) {
        this.type(b)
      } else {
        this.out.push(b)
      }
    }
  }

  /**
   * One key typed into the shell: echoed, and a whole line run.
   *
   * @param b the key
   */
  type(b: number): void {
    this.out.push(b)

    if (b !== 10 && b !== 13) {
      this.line.push(b)

      return
    }
    const line = new TextDecoder().decode(Uint8Array.from(this.line)).trim()
    this.line = []

    if (line !== '') {
      this.say(run(line))
    }
    this.say(SIM_SHELL_PROMPT)
  }
}

/** SERIAL_CONTROL of the simulated autopilot. */
export class SimSerial {
  private readonly devices = new Map<number, SimDevice>()
  /** How many requests came (for any device that is there). */
  requests = 0
  /** How many requests handed a device back. */
  releases = 0
  /** The most bytes one request carried. */
  biggest = 0
  /** The flags of every request, in order. */
  readonly flags: number[] = []
  /** How many requests set a speed (`baudrate` other than 0). */
  baudChanges = 0
  /** Nothing is answered (what is written still arrives). */
  silent = false

  /**
   * SERIAL_CONTROL of a vehicle.
   *
   * @param conn the vehicle's connection
   * @param forMe whether a target is the vehicle
   */
  constructor(
    readonly conn: MavLinkConnection,
    readonly forMe: (system: number, component: number) => boolean,
  ) {}

  /**
   * Whether SERIAL_CONTROL holds `device` (EXCLUSIVE, not yet handed back).
   *
   * @param device the device
   * @returns true while it holds it
   */
  exclusive(device: number): boolean {
    return this.devices.get(device)?.held ?? false
  }

  /**
   * The speed `device` was last set to (0: never set).
   *
   * @param device the device
   * @returns the speed
   */
  baudrate(device: number): number {
    return this.devices.get(device)?.baud ?? 0
  }

  /**
   * `device` says `bytes` by itself (a GPS sending, a shell printing): they wait for the next request with RESPOND.
   *
   * @param device the device
   * @param bytes what it says
   */
  feed(device: number, bytes: Uint8Array): void {
    this.deviceOf(device).out.push(...bytes)
  }

  /**
   * The device with this id (made when it is new).
   *
   * @param id the device
   * @returns the device
   */
  private deviceOf(id: number): SimDevice {
    const made = this.devices.get(id) ?? new SimDevice()
    this.devices.set(id, made)

    return made
  }

  /**
   * Handles one message; whether it was a SERIAL_CONTROL.
   *
   * @param r the message
   * @returns whether it was SERIAL_CONTROL
   */
  handle(r: Received): boolean {
    const m = r.message
    if (!(m instanceof SerialControl)) {
      return false
    }
    if (this.isRequest(m)) {
      this.request(m)
    }

    return true
  }

  /**
   * Whether a SERIAL_CONTROL is a request for a device of this vehicle (not a reply).
   *
   * @param m the message
   * @returns true for a request it takes
   */
  private isRequest(m: SerialControl): boolean {
    return (m.flags & SerialControlFlag.REPLY) === 0 && this.forMe(m.targetSystem, m.targetComponent) && isDevice(m.device)
  }

  /**
   * Takes a request for a device the vehicle has.
   *
   * @param m the request
   */
  private request(m: SerialControl): void {
    this.requests += 1
    this.flags.push(m.flags)
    const dev = this.deviceOf(m.device)
    this.hold(dev, m)
    const n = Math.min(m.count, MAX_DATA)
    this.biggest = Math.max(this.biggest, n)
    dev.write(m.data.slice(0, n), m.device === SerialControlDev.DEV_SHELL)

    if ((m.flags & SerialControlFlag.RESPOND) !== 0 && !this.silent) {
      this.answer(m.device, dev, (m.flags & SerialControlFlag.MULTI) !== 0)
    }
  }

  /**
   * Takes or hands back the device, and sets its speed, as the request says.
   *
   * @param dev the device
   * @param m the request
   */
  private hold(dev: SimDevice, m: SerialControl): void {
    const exclusive = (m.flags & SerialControlFlag.EXCLUSIVE) !== 0
    if (dev.held && !exclusive) {
      this.releases += 1
    }
    dev.held = exclusive

    if (m.baudrate !== 0) {
      dev.baud = m.baudrate
      this.baudChanges += 1
    }
  }

  /**
   * Replies with what `dev` has: one reply, or (`multi`) as many as it takes.
   *
   * @param id the device's id
   * @param dev the device
   * @param multi whether to send all it has
   */
  private answer(id: number, dev: SimDevice, multi: boolean): void {
    do {
      if (dev.out.length === 0) {
        return
      }
      const reply = new SerialControl()
      reply.device = id
      reply.flags = SerialControlFlag.REPLY
      reply.data = dev.out.slice(0, MAX_DATA)
      reply.count = reply.data.length
      dev.out = dev.out.slice(MAX_DATA)
      void sendQuietly(this.conn, reply)
    } while (multi)
  }
}
