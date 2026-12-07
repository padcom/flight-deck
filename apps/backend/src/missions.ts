// The vehicle's mission: read, and written and read back. The vehicle's item 0 is its home: it is left out of what is read and
// put in front of what is written (the vehicle keeps its own in its place).
import type { ControlOutcome, MissionItem, MissionKind, MissionProgress, MissionReadOutcome } from '@flight-deck/contract'
import { MavCmd, MavLinkError, MavMissionType } from '@flight-deck/mavlink'
import {
  FtpClient, FtpError, MissionClient, MissionEntry, type MissionOptions, missionResultName, putFile,
} from '@flight-deck/vehicle'
import type { VehicleLink } from './link'
import { missionFile, missionPath } from './missionFile'
import { DONE } from './outcomes'

/** The commands whose place the vehicle keeps to the digit (ArduPilot's AP_Mission::stored_in_location, of those that fly). */
const PLACED: ReadonlySet<number> = new Set([
  MavCmd.NAV_WAYPOINT,
  MavCmd.NAV_LOITER_UNLIM,
  MavCmd.NAV_LOITER_TURNS,
  MavCmd.NAV_LOITER_TIME,
  MavCmd.NAV_LAND,
  MavCmd.NAV_TAKEOFF,
  MavCmd.NAV_LOITER_TO_ALT,
  MavCmd.NAV_SPLINE_WAYPOINT,
  MavCmd.NAV_VTOL_TAKEOFF,
  MavCmd.NAV_VTOL_LAND,
  // the fences' and the rally points'
  5000,
  5001,
  5002,
  5003,
  5004,
  5100,
])

/** The types of the lists, as the vehicle names them. */
const TYPES: Readonly<Record<MissionKind, number>> = {
  mission: MavMissionType.MISSION, fence: MavMissionType.FENCE, rally: MavMissionType.RALLY,
}

/** How far an altitude may be from the one written (m): the vehicle keeps centimetres. */
const ALTITUDE_M = 0.02

/** A refusal. */
type Refusal = Extract<ControlOutcome, { ok: false }>

/**
 * A parameter from the wire.
 *
 * @param value the number
 * @returns the number, or null for a NaN
 */
const fromFloat = (value: number): number | null => (Number.isNaN(value) ? null : value)

/**
 * An item as the UI has it.
 *
 * @param entry the vehicle's item
 * @returns the item
 */
function itemOf(entry: MissionEntry): MissionItem {
  const { command, frame, x, y, z } = entry
  const [p1, p2, p3, p4] = [entry.param1, entry.param2, entry.param3, entry.param4].map(fromFloat)

  return { command, frame, p1: p1!, p2: p2!, p3: p3!, p4: p4!, x, y, z, autocontinue: entry.autocontinue !== 0 }
}

/**
 * An item as the vehicle takes it.
 *
 * @param item the item
 * @returns the entry
 */
function entryOf(item: MissionItem): MissionEntry {
  const { command, frame, x, y, z } = item
  const [param1, param2, param3, param4] = [item.p1, item.p2, item.p3, item.p4].map(value => value ?? NaN)

  return Object.assign(new MissionEntry(command, { frame, x, y, z }), {
    param1, param2, param3, param4, autocontinue: Number(item.autocontinue),
  })
}

/**
 * Whether an item read back is at the place it was written at.
 *
 * @param written the item written
 * @param held the item read back
 * @returns true when it is, or when its place says nothing (a command without one, or "where it is")
 */
function samePlace(written: MissionEntry, held: MissionEntry): boolean {
  if (!PLACED.has(written.command) || Math.hypot(written.x, written.y) === 0) {
    return true
  }
  const off = Math.hypot(written.x - held.x, written.y - held.y)

  return off === 0 && Math.abs(written.z - held.z) <= ALTITUDE_M
}

/**
 * The number of the first item the vehicle holds otherwise than it was written.
 *
 * @param written the items written
 * @param held the items read back
 * @param first the number of the first (a mission's 0 is home, which is the vehicle's own)
 * @returns the number, or -1 when they all are as written
 */
function firstWrong(written: MissionEntry[], held: MissionEntry[], first: number): number {
  const wrong = (entry: MissionEntry, seq: number): boolean => {
    const other = held[seq]

    return seq >= first && (other?.command !== entry.command || !samePlace(entry, other))
  }
  const seq = written.findIndex(wrong)

  return seq < 0 && held.length !== written.length ? written.length : seq
}

/**
 * The number of a list's first item that is its own.
 *
 * @param kind the list
 * @returns 1 for a mission (0 is home), else 0
 */
function firstOf(kind: MissionKind): number {
  return Number(kind === 'mission')
}

/**
 * A transfer that failed, as the UI hears it.
 *
 * @param error what it ended with
 * @returns the refusal
 */
function refusalOf(error: unknown): Refusal {
  if (!(error instanceof MavLinkError)) {
    throw error
  }
  const { result } = { result: -1, ...error as { result?: number } }
  if (error.code === 'ABORTED') {
    return { ok: false, reasonKey: 'mission.stopped' }
  }

  return result >= 0
    ? { ok: false, reasonKey: 'mission.refused', reasonParams: { result: missionResultName(result) } }
    : { ok: false, reasonKey: 'mission.failed', reasonParams: { error: error.message } }
}

/**
 * Runs a transfer.
 *
 * @param work the transfer
 * @returns what it gives, or why it failed
 */
async function attempt<T>(work: () => Promise<T>): Promise<T | Refusal> {
  try {
    return await work()
  } catch (error) {
    return refusalOf(error)
  }
}

/** How items are written. */
interface Putting {
  /** Of what they are. */
  kind: MissionKind
  /** Whose. */
  system: number | undefined
  /** Finds the first that is wrong. */
  check: () => Promise<number>
}

/**
 * Lets a vehicle's refusal of a file pass.
 *
 * @param error what came of it
 * @returns false
 */
function refusable(error: unknown): false {
  if (!(error instanceof FtpError)) {
    throw error
  }

  return false
}

/** The missions of the link's vehicles. */
export class Missions {
  /** Whether items are tried as a file first. */
  fast = false

  /** The vehicles with a transfer under way, and what stops it. */
  private readonly busy = new Map<number, AbortController>()

  /**
   * The missions.
   *
   * @param link the link
   * @param progress hears how far a transfer is
   * @param options how the transfers wait and retry
   */
  constructor(
    private readonly link: VehicleLink,
    private readonly progress: (progress: MissionProgress) => void,
    private readonly options: MissionOptions = {},
  ) {}

  /**
   * Reads a vehicle's mission, or another of its lists.
   *
   * @param kind which
   * @param system the vehicle (default: the selected one)
   * @returns its items, or why not
   */
  read(kind: MissionKind = 'mission', system?: number): Promise<MissionReadOutcome> {
    return this.alone(system, async transfer => {
      const entries = await transfer('read').download(TYPES[kind])

      return { ok: true, items: entries.slice(firstOf(kind)).map(itemOf) }
    })
  }

  /**
   * Writes a mission, or another list, to a vehicle, and reads it back.
   *
   * @param items the items
   * @param kind which
   * @param system the vehicle (default: the selected one)
   * @returns how it ended
   */
  write(items: readonly MissionItem[], kind: MissionKind = 'mission', system?: number): Promise<ControlOutcome> {
    if (items.length === 0) {
      return this.clear(kind, system)
    }
    const home = new MissionEntry(MavCmd.NAV_WAYPOINT, { frame: 0, x: 0, y: 0, z: 0 })
    const entries = [home].slice(0, firstOf(kind)).concat(items.map(entryOf))

    return this.alone<ControlOutcome>(system, async transfer => {
      const check = async (): Promise<number> => (
        firstWrong(entries, await transfer('verify').download(TYPES[kind]), firstOf(kind))
      )
      const wrong = await this.put(transfer('write'), entries, { kind, system, check })

      return wrong < 0
        ? DONE
        : { ok: false, reasonKey: 'mission.differs', reasonParams: { number: wrong + 1 - firstOf(kind) } }
    })
  }

  /**
   * Writes items, as a file first if they are to be, and reads them back.
   *
   * @param client writes them
   * @param entries the items
   * @param how how, and what finds the first that is wrong
   * @returns the first that is wrong (-1: none)
   */
  private async put(client: MissionClient, entries: MissionEntry[], how: Putting): Promise<number> {
    if (this.fast && await this.asFile(client, entries, how) && await how.check() < 0) {
      return -1
    }
    await client.upload(entries, TYPES[how.kind])

    return how.check()
  }

  /**
   * Writes items as a file.
   *
   * @param client what is told how far it is
   * @param entries the items
   * @param how of what they are, and whose
   * @returns false when the vehicle can't take them so
   */
  private async asFile(client: MissionClient, entries: MissionEntry[], how: Putting): Promise<boolean> {
    const { conn, target } = this.link.connection(how.system)!
    const data = missionFile(entries, how.kind)
    const tell = (bytes: number): void => client.progress(Math.floor(bytes / data.length * entries.length), entries.length)
    const ftp = new FtpClient(conn, target, { signal: this.busy.get(target.system)!.signal, seq: Date.now() % 65_536 })
    try {
      await putFile(ftp, missionPath(how.kind), data, tell)

      return true
    } catch (error) {
      // (one that was stopped is not begun again)
      if (this.busy.get(target.system)!.signal.aborted) {
        throw error
      }

      return refusable(error)
    }
  }

  /**
   * Stops the transfer under way.
   *
   * @param system the vehicle (default: the selected one)
   * @returns done, also when there is none
   */
  stop(system?: number): ControlOutcome {
    const to = this.link.connection(system)
    this.busy.get(Number(to?.target.system))?.abort()

    return DONE
  }

  /**
   * Clears what a vehicle holds (an empty upload would cut a mission that is being flown: a clear is refused then).
   *
   * @param kind what
   * @param system the vehicle (default: the selected one)
   * @returns how it went
   */
  private clear(kind: MissionKind, system?: number): Promise<ControlOutcome> {
    return this.alone<ControlOutcome>(system, async transfer => {
      await transfer('write').clear(TYPES[kind])
      const held = await transfer('verify').download(TYPES[kind])

      return held.length <= firstOf(kind) ? DONE : { ok: false, reasonKey: 'mission.differs', reasonParams: { number: 1 } }
    })
  }

  /**
   * Runs a transfer with a vehicle, unless it has one under way.
   *
   * @param system the vehicle (default: the selected one)
   * @param work the transfer, given what makes a client for each stage of it
   * @returns what it gives, or why not
   */
  private async alone<T>(
    system: number | undefined,
    work: (transfer: (stage: MissionProgress['stage']) => MissionClient) => Promise<T>,
  ): Promise<T | Refusal> {
    const to = this.link.connection(system)
    if (to === null) {
      return { ok: false, reasonKey: 'vehicle.notConnected' }
    }
    const id = to.target.system
    if (this.busy.has(id)) {
      return { ok: false, reasonKey: 'mission.busy' }
    }
    const stopper = new AbortController()
    this.busy.set(id, stopper)
    const client = (stage: MissionProgress['stage']): MissionClient => Object.assign(
      new MissionClient(to.conn, to.target, { ...this.options, signal: stopper.signal }),
      { progress: (done: number, total: number) => this.progress({ system: id, stage, done, total }) },
    )
    try {
      return await attempt(() => work(client))
    } finally {
      this.busy.delete(id)
    }
  }
}
