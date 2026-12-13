// The vehicle's Remote ID (Mission Planner's Open Drone ID): its transmitter is told who flies and where they are, over and over,
// as the law of some countries wants it sent; and what it says of arming is heard. Where the operator is comes from a GPS of this
// computer's: one that knows no place, or says none for a while, is never given as if it did.
import type { ControlOutcome, RemoteIdSetup, RemoteIdState, ToolPort } from '@flight-deck/contract'
import {
  type ByteStream, type MavLinkData, OpenDroneIdArmStatus, OpenDroneIdBasicId, OpenDroneIdOperatorId, OpenDroneIdSelfId,
  OpenDroneIdSystem, type Received,
} from '@flight-deck/mavlink'
import type { VehicleLink } from './link'
import { heightOfLine, placeOfLine } from './nmea'
import { DONE, refusal } from './outcomes'
import type { ToolPorts } from './ports'
import { Tap, chunksOf } from './tap'

/** How old the operator's place, and what is said of arming, may be (ms). */
const FRESH_MS = 5000

/** How often one of the four messages is sent (ms): each once a second. */
const EVERY_MS = 250

/** The seconds from 1970 to the beginning of Remote ID's time (2019). */
const EPOCH = 1_546_300_800

/** A height that is not known (m). */
const NO_HEIGHT = -1000

/** The longest texts. */
const LONGEST = { id: 20, operatorId: 20, description: 23 } as const

/**
 * An operator id as the EU and the UK give it (EN 4709-002): the country, 12 characters and a check character, which are sent;
 * then, after a dash or not, a private key of 3 characters, which never is.
 */
const REGISTERED = /^\s*(?<sent>[A-Z]{3}[0-9a-z]{13})[^0-9A-Za-z]?[0-9a-z]{3}\s*$/iu

/** MAV_ODID_DESC_TYPE_EMERGENCY, and what is said of one. */
const EMERGENCY = { descriptionType: 1, description: 'Pilot emergency' }

/** MAV_ODID_OPERATOR_LOCATION_TYPE: of a GPS, or fixed. */
const LOCATION = { gps: 1, fixed: 2 }

/** Where the operator is. */
interface Place {
  lat: number
  lon: number
  /** Metres above the ellipsoid, or null when that is not known. */
  alt: number | null
}

/** What it needs of the app. */
export interface RemoteIdParts {
  /** The link. */
  link: Pick<VehicleLink, 'connection'>
  /** Opens the GPS's port. */
  ports: Pick<ToolPorts, 'open'>
  /** Hears how it is. */
  tell(state: RemoteIdState): void
  /** How often a message is sent (ms). */
  every?: number
}

/**
 * Whether every text fits its message: as long as it may be at most, and plain ASCII.
 *
 * @param setup what is to be sent
 * @returns true when they do
 */
function fits(setup: RemoteIdSetup): boolean {
  return Object.entries(LONGEST).every(([name, most]) => {
    const text = setup[name as keyof typeof LONGEST]

    return text.length <= most && /^[\x20-\x7E]*$/u.test(text)
  })
}

/**
 * The operator id as it is sent: one of the EU or the UK without its private key, any other as it is.
 *
 * @param operatorId the operator id as it was typed
 * @returns what is sent
 */
export function sentOperatorId(operatorId: string): string {
  return REGISTERED.exec(operatorId)?.groups?.sent ?? operatorId
}

/**
 * Who flies what: the messages that do not change.
 *
 * @param setup what is to be sent
 * @param emergency whether an emergency is declared
 * @returns the messages
 */
function identity(setup: RemoteIdSetup, emergency: boolean): MavLinkData[] {
  const { id, idType, uaType, operatorId, description } = setup

  return [
    Object.assign(new OpenDroneIdBasicId(), { idType, uaType, uasId: [...new TextEncoder().encode(id)] }),
    Object.assign(new OpenDroneIdSelfId(), emergency ? EMERGENCY : { descriptionType: 0, description }),
    Object.assign(new OpenDroneIdOperatorId(), { operatorId: sentOperatorId(operatorId) }),
  ]
}

/**
 * Where the operator is, as a message.
 *
 * @param setup what is to be sent
 * @param place the place
 * @returns the message
 */
function system(setup: RemoteIdSetup, place: Place): MavLinkData {
  const { euCategory, euClass, operator } = setup

  return Object.assign(new OpenDroneIdSystem(), {
    operatorLatitude: Math.round(place.lat * 1e7), operatorLongitude: Math.round(place.lon * 1e7),
    operatorAltitudeGeo: place.alt ?? NO_HEIGHT, operatorLocationType: LOCATION[operator.kind],
    areaCount: 1, areaCeiling: NO_HEIGHT, areaFloor: NO_HEIGHT,
    classificationType: Number(euCategory > 0), categoryEu: euCategory, classEu: euClass,
    timestamp: Math.floor(Date.now() / 1000) - EPOCH,
  })
}

/** The vehicle's Remote ID. */
export class RemoteId {
  private readonly tap: Tap
  private run: { setup: RemoteIdSetup, release: () => void } | null = null
  private opening = false
  private place: Place | null = null
  private placedAt = 0
  private arm: RemoteIdState['arm'] = null
  private heardAt = 0
  private emergency = false
  private turn = 0
  private said = ''

  /**
   * The Remote ID of the link's vehicle.
   *
   * @param parts what it needs
   */
  constructor(private readonly parts: RemoteIdParts) {
    this.tap = new Tap(parts.link, received => this.hear(received))
    setInterval(() => this.round(), parts.every ?? EVERY_MS).unref()
  }

  /**
   * Begins to tell the transmitter what to send.
   *
   * @param setup what
   * @returns how it went
   */
  start(setup: RemoteIdSetup): ControlOutcome | Promise<ControlOutcome> {
    const why = this.objection(setup)
    if (why !== null) {
      return refusal(why)
    }
    const { operator } = setup

    return operator.kind === 'gps' ? this.withGps(setup, operator) : this.begin(setup, () => undefined, operator)
  }

  /**
   * Why it can't begin.
   *
   * @param setup what is to be sent
   * @returns the message, or null
   */
  private objection(setup: RemoteIdSetup): string | null {
    if (this.run !== null || this.opening) {
      return 'remoteId.reason.running'
    }

    return fits(setup) ? null : 'remoteId.reason.text'
  }

  /**
   * Ends it.
   *
   * @returns done
   */
  stop(): ControlOutcome {
    this.run?.release()
    this.run = null
    this.emergency = false
    this.say()

    return DONE
  }

  /**
   * Declares an emergency, or takes that back.
   *
   * @param on whether there is one
   * @returns how it went
   */
  declare(on: boolean): ControlOutcome {
    if (this.run === null) {
      return refusal('remoteId.reason.off')
    }
    this.emergency = on
    this.say()

    return DONE
  }

  /**
   * Begins, with the operator's place from a GPS.
   *
   * @param setup what is sent
   * @param port the GPS's port
   * @returns how it went
   */
  private async withGps(setup: RemoteIdSetup, port: ToolPort): Promise<ControlOutcome> {
    this.opening = true
    const opened = await this.parts.ports.open(port)
    this.opening = false

    if (!opened.ok) {
      return opened
    }
    void this.listen(opened.stream)

    return this.begin(setup, opened.release, null)
  }

  /**
   * Begins.
   *
   * @param setup what is sent
   * @param release lets the GPS's port go
   * @param place where the operator is, if that is known
   * @returns done
   */
  private begin(setup: RemoteIdSetup, release: () => void, place: Place | null): ControlOutcome {
    this.run = { setup, release }
    this.place = place
    this.say()

    return DONE
  }

  /**
   * Where the operator is now.
   *
   * @returns the place, or null when it is not known
   */
  private operator(): Place | null {
    const fixed = this.run?.setup.operator.kind === 'fixed'

    return fixed || Date.now() - this.placedAt < FRESH_MS ? this.place : null
  }

  /** Listens to the link, and sends the next message. */
  private round(): void {
    if (this.tap.follow()) {
      this.arm = null
    }
    this.say()
    this.send()
  }

  /** Sends the next message. */
  private send(): void {
    const at = this.parts.link.connection()
    if (this.run === null || at === null) {
      return
    }
    const place = this.operator()
    const messages = [...identity(this.run.setup, this.emergency), ...place === null ? [] : [system(this.run.setup, place)]]
    const { system: targetSystem, component: targetComponent } = at.target
    this.turn += 1
    void at.conn.send(Object.assign(messages[this.turn % messages.length]!, { targetSystem, targetComponent }))
  }

  /**
   * Hears a message: what the vehicle's transmitter says of arming.
   *
   * @param received the message
   */
  private hear(received: Received): void {
    const { message, packet } = received
    if (message instanceof OpenDroneIdArmStatus && packet.header.sysid === this.parts.link.connection()?.target.system) {
      this.arm = { good: message.status === 0, error: message.error }
      this.heardAt = Date.now()
    }
  }

  /**
   * How it is.
   *
   * @returns it
   */
  private state(): RemoteIdState {
    const on = this.run !== null
    const place = on ? this.operator() : null

    return {
      on, place: place && { lat: place.lat, lon: place.lon },
      arm: Date.now() - this.heardAt < FRESH_MS ? this.arm : null, emergency: this.emergency,
    }
  }

  /** Says how it is, when that changed. */
  private say(): void {
    const state = this.state()
    const text = JSON.stringify(state)
    if (text !== this.said) {
      this.said = text
      this.parts.tell(state)
    }
  }

  /**
   * Listens to the GPS until its port is closed.
   *
   * @param stream the port
   */
  private async listen(stream: ByteStream): Promise<void> {
    let text = ''
    try {
      for await (const bytes of chunksOf(stream)) {
        const lines = (text + new TextDecoder('latin1').decode(bytes)).split('\n')
        text = lines.pop()!.slice(-200)
        lines.forEach(line => this.take(line))
      }
    } catch {
      // It was pulled out: its place grows old.
    }
  }

  /**
   * Takes a line of the GPS's.
   *
   * @param line the line
   */
  private take(line: string): void {
    const place = placeOfLine(line)
    if (place !== undefined) {
      this.place = place && { ...place, alt: heightOfLine(line) }
      this.placedAt = Date.now()
    }
  }
}
