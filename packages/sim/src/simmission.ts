// The missions, fences and rally points of the simulated autopilot, as ArduPilot (Copter 4.7.2, SITL and the source:
// GCS_MAVLink/MissionItemProtocol*.cpp, AP_Mission.cpp) does them. What the mission client (@flight-deck/vehicle's
// mission.ts) does against a real vehicle is what a test of it can do against this:
//  - UPLOAD: MISSION_COUNT; a count above what the vehicle holds is NO_SPACE (`maxMission` 650, `maxFence` 70,
//    `maxRally` 46: SITL's); the vehicle TRUNCATES to the count AT ONCE (no guard, also while it flies the mission,
//    armed or not) and asks for the items with the OLD MISSION_REQUEST(seq), one at a time, and again about every second
//    (`update`) while it hears nothing. An item that is not the one it asked for gets an ACK of INVALID_SEQUENCE and the
//    transfer goes on; an item from another sender, DENIED. Items are written AS THEY COME (an item below the count it
//    has is replaced, the next one is appended): a transfer that stops half way leaves a MIXTURE, with no rollback.
//    After the last item the vehicle sends MISSION_ACK (ACCEPTED). A count from the sender that is uploading restarts
//    the transfer; from another, DENIED. A count of 0 truncates to nothing (and is ACCEPTED), also while armed and
//    running.
//  - DOWNLOAD: MISSION_REQUEST_LIST is answered with MISSION_COUNT (DENIED while an upload is under way),
//    MISSION_REQUEST_INT(seq) with MISSION_ITEM_INT (INVALID_SEQUENCE past the end); the GCS' final ACK is let go.
//  - THE HOME POSITION: item 0 of the MISSION type is the vehicle's own HOME (NAV_WAYPOINT, frame 0, `homeLat`,
//    `homeLon`, `homeAmsl`), and the count includes it. A fresh vehicle holds just that. An uploaded item 0 is replaced
//    by it.
//  - FENCE and RALLY items come back with `autocontinue` 0, as the vehicle writes them.
//  - CLEAR: MISSION_CLEAR_ALL of one type is ACCEPTED, but ERROR while the vehicle is armed and flies its mission
//    (`running`: AP_Mission::clear); the type 255 is UNSUPPORTED.
//  - THE FLIGHT, scripted: `start` sets the vehicle flying its mission from item 1 (it needs a mission of more than the
//    home, else it does not start); `step` reaches the item it is on (MISSION_ITEM_REACHED) and goes on to the next,
//    and after the last the mission is COMPLETE (`running` off); `autoStep` does a step at every `update`.
//    MISSION_CURRENT (seq, total WITHOUT home, state) is sent at every `update` while `stream` is on, and at once when
//    the current item is set. MAV_CMD_DO_SET_MISSION_CURRENT and MISSION_SET_CURRENT move to an item that exists
//    (FAILED for the command, nothing for the message, when it does not).
// What a test reads: `held(type)` (the items as the vehicle has them), `uploads` (transfers that ended ACCEPTED),
// `counts`, `current`, `reached`, `running`, `setCurrents` (how many DO_SET_MISSION_CURRENT commands came: to check that
// none was sent twice), `setCurrentMessages` and `clears` (the same for MISSION_SET_CURRENT and MISSION_CLEAR_ALL).
// Faults: `refuse` (a count is answered with this MAV_MISSION_RESULT), `deaf` (nothing is answered), `swallowAcks` (a
// number of the next acks, of an upload or a clear, are not sent).
import {
  CommandAck, CommandLong, MavCmd, MavFrame, MavMissionResult, MavMissionType, MavResult, MissionAck, MissionClearAll,
  MissionCount, MissionCurrent, MissionItemInt, MissionItemReached, MissionRequest, MissionRequestInt,
  MissionRequestList, MissionSetCurrent, type MavLinkConnection, type MavLinkData, type Received,
} from '@flight-deck/mavlink'
import { MissionEntry } from '@flight-deck/vehicle'

/** MISSION_STATE: no mission. */
const STATE_NO_MISSION = 1
/** MISSION_STATE: not started. */
const STATE_NOT_STARTED = 2
/** MISSION_STATE: active. */
const STATE_ACTIVE = 3
/** MISSION_STATE: complete. */
const STATE_COMPLETE = 5

/** The messages of the mission protocol the vehicle takes (and the command that sets the current item apart). */
type MissionMessage
  = | MissionCount | MissionItemInt | MissionRequestList | MissionRequestInt | MissionClearAll | MissionSetCurrent
    | MissionAck

/** A message's class and what the vehicle does with one (from the sender's system and component). */
type Handler = [abstract new (...args: never[]) => MavLinkData, (m: MissionMessage, sender: number, component: number) => void]

/**
 * The whole number a float parameter holds, as Pikoc's `as int` makes it (towards 0; NaN is 0).
 *
 * @param value the parameter
 * @returns the number
 */
function whole(value: number): number {
  return Math.trunc(value) || 0
}

/**
 * Whether a MAV_MISSION_TYPE is one the vehicle has: MISSION, FENCE or RALLY.
 *
 * @param type the type
 * @returns true for 0, 1 and 2
 */
function knownType(type: number): boolean {
  return type >= 0 && type <= 2
}

/**
 * Whether an item is an order to the vehicle and not a part of an upload: one of the MISSION type whose `current` is 2
 * or 3.
 *
 * @param m the item
 * @returns true for an order
 */
function isOrder(m: MissionItemInt): boolean {
  return m.missionType === MavMissionType.MISSION && [2, 3].includes(m.current)
}

/** What the missions of the simulated autopilot work with (Pikoc's six constructor parameters). */
export interface SimMissionsOptions {
  /** The vehicle's connection. */
  conn: MavLinkConnection
  /** Whether the vehicle is armed. */
  armed: () => boolean
  /** Whether a message to `system` / `component` is for this vehicle. */
  forMe: (system: number, component: number) => boolean
  /** Home's latitude (degrees times 1e7). */
  homeLat: () => number
  /** Home's longitude (degrees times 1e7). */
  homeLon: () => number
  /** Home's altitude (metres above sea level). */
  homeAmsl: () => number
}

/** The missions of the simulated autopilot. */
export class SimMissions {
  /** The vehicle's connection. */
  readonly conn: MavLinkConnection
  /** Whether the vehicle is armed. */
  readonly armed: () => boolean
  /** Whether a message to `system` / `component` is for this vehicle. */
  readonly forMe: (system: number, component: number) => boolean
  /** Where home is: latitude in degrees times 1e7. */
  readonly homeLat: () => number
  /** Where home is: longitude in degrees times 1e7. */
  readonly homeLon: () => number
  /** Where home is: metres above sea level. */
  readonly homeAmsl: () => number
  /**
   * What the vehicle holds, by type: the items after home for the MISSION type (home is added when it is read), all of
   * them for the others.
   */
  readonly stored = new Map<number, MissionEntry[]>()
  /** The most items of the MISSION type it takes (what SITL says), the home included. */
  maxMission = 650
  /** The most items of the FENCE type. */
  maxFence = 70
  /** The most items of the RALLY type. */
  maxRally = 46
  /** How long (ms) the vehicle waits for the item it asked for before it asks again (ArduPilot: about a second). */
  askAgainMs = 1000
  /** Every count is answered with this MAV_MISSION_RESULT (0: it is not). */
  refuse = 0
  /** Nothing is answered. */
  deaf = false
  /** How many of the next acks of an upload or a clear are not sent. */
  swallowAcks = 0
  /** MISSION_CURRENT is sent at every `update` (off by default: the simulator sends nothing a test does not want). */
  stream = false
  /** Every `update` is a `step` while the mission runs. */
  autoStep = false
  /** Transfers that ended ACCEPTED. */
  uploads = 0
  /** Counts that came. */
  counts = 0
  /** DO_SET_MISSION_CURRENT commands that came. */
  setCurrents = 0
  /**
   * MISSION_CLEAR_ALL messages that came for this vehicle (of any type, answered or not): to check that a clear was
   * sent once and not twice.
   */
  clears = 0
  /** MISSION_SET_CURRENT messages (not the command) that came for this vehicle. */
  setCurrentMessages = 0
  /** The item the vehicle is on (0: none yet, as before a start). */
  current = 0
  /** The last item it reached (-1: none). */
  reached = -1
  /** How many items with `current` 2 (a guided go-to) came. */
  guidedItems = 0
  /** How many items with `current` 3 (a change of altitude) came. */
  altitudeItems = 0
  /** Whether the vehicle is in GUIDED (a go-to is ERROR when not). */
  guided = false
  /** Whether it flies its mission now. */
  running = false
  /** The type of the upload that is under way (-1: none). */
  receiving = -1
  private complete = false
  private fromSystem = 0
  private fromComponent = 0
  private expected = 0
  private nextSeq = 0
  private askedAt = 0
  private readonly handlers: Handler[] = [
    [MissionCount, (m, s, c) => this.onCount(m as MissionCount, s, c)],
    [MissionItemInt, (m, s, c) => this.onItem(m as MissionItemInt, s, c)],
    [MissionRequestList, (m, s, c) => this.onList(m as MissionRequestList, s, c)],
    [MissionRequestInt, (m, s, c) => this.onRequest(m as MissionRequestInt, s, c)],
    [MissionClearAll, (m, s, c) => this.onClear(m as MissionClearAll, s, c)],
    [MissionSetCurrent, m => this.onSetCurrent(m as MissionSetCurrent)],
    // (the GCS' end of a download)
    [MissionAck, () => undefined],
  ]

  /**
   * The missions of a simulated vehicle.
   *
   * @param options the connection, the vehicle's state and where its home is
   */
  constructor(options: SimMissionsOptions) {
    this.conn = options.conn
    this.armed = options.armed
    this.forMe = options.forMe
    this.homeLat = options.homeLat
    this.homeLon = options.homeLon
    this.homeAmsl = options.homeAmsl
  }

  /**
   * The items of `type` as the vehicle has them: for the MISSION type home first (the vehicle's own), then what was
   * uploaded.
   *
   * @param type the MAV_MISSION_TYPE
   * @returns the items
   */
  held(type: number): MissionEntry[] {
    const own = this.stored.get(type) ?? []
    if (type !== MavMissionType.MISSION) {
      return own
    }

    return [this.homeItem(), ...own]
  }

  /**
   * Puts `items` (home not among them) in the vehicle as the `type`, as if they had been uploaded (a test's starting
   * point).
   *
   * @param type the MAV_MISSION_TYPE
   * @param items the items
   */
  put(type: number, items: MissionEntry[]): void {
    this.stored.set(type, items)
  }

  /**
   * The home item: where the vehicle's home is, above sea level.
   *
   * @returns the item
   */
  homeItem(): MissionEntry {
    const item = new MissionEntry(MavCmd.NAV_WAYPOINT, {
      frame: MavFrame.GLOBAL, x: this.homeLat(), y: this.homeLon(), z: Math.fround(this.homeAmsl()),
    })
    item.autocontinue = 1

    return item
  }

  /**
   * Handles one message.
   *
   * @param r the message
   * @returns whether it was one of the mission protocol's (or the command that sets the current item)
   */
  handle(r: Received): boolean {
    const m = r.message
    if (m instanceof CommandLong) {
      return this.handleCommand(m)
    }
    const handler = this.handlers.find(([type]) => m instanceof type)
    if (handler === undefined) {
      return false
    }
    handler[1](m as MissionMessage, r.packet.header.sysid, r.packet.header.compid)

    return true
  }

  /**
   * What the vehicle does with time: asks again for the item it is waiting for, goes on in its mission when `autoStep`
   * is on, and says which item it is on (MISSION_CURRENT) when `stream` is on.
   */
  update(): void {
    if (this.deaf) {
      return
    }
    this.askAgain()
    this.autoAdvance()

    if (this.stream) {
      this.sendCurrent()
    }
  }

  /**
   * The most items of `type`.
   *
   * @param type the MAV_MISSION_TYPE
   * @returns the most items it takes
   */
  maxOf(type: number): number {
    if (type === MavMissionType.MISSION) {
      return this.maxMission
    }

    return type === MavMissionType.FENCE ? this.maxFence : this.maxRally
  }

  /**
   * Sets the vehicle flying its mission from item 1 (not when it holds nothing but home).
   *
   * @returns whether it did
   */
  start(): boolean {
    if (this.held(MavMissionType.MISSION).length < 2) {
      return false
    }
    this.running = true
    this.complete = false
    this.current = 1
    this.reached = -1
    this.sendCurrent()

    return true
  }

  /**
   * The vehicle reaches the item it is on (MISSION_ITEM_REACHED) and goes on to the next; after the last the mission is
   * complete.
   */
  step(): void {
    if (!this.running) {
      return
    }
    this.reached = this.current
    const r = new MissionItemReached()
    r.seq = this.current
    void this.conn.send(r)

    if (this.current + 1 >= this.held(MavMissionType.MISSION).length) {
      this.running = false
      this.complete = true
    } else {
      this.current += 1
    }
    this.sendCurrent()
  }

  /**
   * Whether the vehicle is armed.
   *
   * @returns true when armed
   */
  private isArmed(): boolean {
    return this.armed()
  }

  /**
   * Whether a message is for this vehicle and the vehicle answers.
   *
   * @param m the message
   * @param m.targetSystem the system it is for
   * @param m.targetComponent the component it is for
   * @returns true when it is to be answered
   */
  private heeds(m: { targetSystem: number, targetComponent: number }): boolean {
    return this.forMe(m.targetSystem, m.targetComponent) && !this.deaf
  }

  /**
   * Whether the sender is the one that is uploading.
   *
   * @param sender its system
   * @param component its component
   * @returns true when it is
   */
  private isUploader(sender: number, component: number): boolean {
    return sender === this.fromSystem && component === this.fromComponent
  }

  /**
   * A COMMAND_LONG: only DO_SET_MISSION_CURRENT is the missions'.
   *
   * @param m the command
   * @returns whether it was DO_SET_MISSION_CURRENT
   */
  private handleCommand(m: CommandLong): boolean {
    if (m.command !== MavCmd.DO_SET_MISSION_CURRENT) {
      return false
    }
    if (this.heeds(m)) {
      this.setCurrentCommand(whole(m.param1), whole(m.param2) !== 0)
    }

    return true
  }

  /**
   * MISSION_COUNT.
   *
   * @param m the count
   * @param sender the sender's system
   * @param component the sender's component
   */
  private onCount(m: MissionCount, sender: number, component: number): void {
    if (this.heeds(m)) {
      this.count(m, sender, component)
    }
  }

  /**
   * MISSION_ITEM_INT: an item of an upload, or an order (`current` 2 or 3).
   *
   * @param m the item
   * @param sender the sender's system
   * @param component the sender's component
   */
  private onItem(m: MissionItemInt, sender: number, component: number): void {
    if (!this.heeds(m)) {
      return
    }
    if (isOrder(m)) {
      this.flagged(m, sender, component)
    } else {
      this.item(m, sender, component)
    }
  }

  /**
   * MISSION_REQUEST_LIST.
   *
   * @param m the request
   * @param sender the sender's system
   * @param component the sender's component
   */
  private onList(m: MissionRequestList, sender: number, component: number): void {
    if (this.heeds(m)) {
      this.list(m.missionType, sender, component)
    }
  }

  /**
   * MISSION_REQUEST_INT.
   *
   * @param m the request
   * @param sender the sender's system
   * @param component the sender's component
   */
  private onRequest(m: MissionRequestInt, sender: number, component: number): void {
    if (this.heeds(m)) {
      this.request(m.seq, m.missionType, sender, component)
    }
  }

  /**
   * MISSION_CLEAR_ALL: counted when it came, deaf or not (a test of "sent once" has a vehicle that does not answer).
   *
   * @param m the clear
   * @param sender the sender's system
   * @param component the sender's component
   */
  private onClear(m: MissionClearAll, sender: number, component: number): void {
    if (!this.forMe(m.targetSystem, m.targetComponent)) {
      return
    }
    this.clears += 1

    if (!this.deaf) {
      this.clear(m.missionType, sender, component)
    }
  }

  /**
   * MISSION_SET_CURRENT: counted when it came, deaf or not.
   *
   * @param m the message
   */
  private onSetCurrent(m: MissionSetCurrent): void {
    if (!this.forMe(m.targetSystem, m.targetComponent)) {
      return
    }
    this.setCurrentMessages += 1

    if (!this.deaf) {
      this.setCurrentMessage(m.seq)
    }
  }

  /** Asks again for the item the vehicle waits for, when it has heard nothing for `askAgainMs`. */
  private askAgain(): void {
    if (this.receiving >= 0 && Date.now() - this.askedAt >= this.askAgainMs) {
      this.ask()
    }
  }

  /** A step of the mission, when `autoStep` is on and the mission runs. */
  private autoAdvance(): void {
    if (this.autoStep && this.running) {
      this.step()
    }
  }

  /**
   * Why a count can't start an upload because of what is going on: an unknown type, or someone else uploading.
   *
   * @param type the MAV_MISSION_TYPE
   * @param sender the sender's system
   * @param component the sender's component
   * @returns the MAV_MISSION_RESULT, 0 when there is no reason
   */
  private busyFor(type: number, sender: number, component: number): number {
    if (!knownType(type)) {
      return MavMissionResult.UNSUPPORTED
    }
    if (this.receiving >= 0 && !this.isUploader(sender, component)) {
      // someone else is uploading
      return MavMissionResult.DENIED
    }

    return 0
  }

  /**
   * Why a count is refused (an upload under way from the same sender is let go first).
   *
   * @param m the count
   * @param sender the sender's system
   * @param component the sender's component
   * @returns the MAV_MISSION_RESULT, 0 when it is taken
   */
  private countRefusal(m: MissionCount, sender: number, component: number): number {
    const busy = this.busyFor(m.missionType, sender, component)
    if (busy !== 0) {
      return busy
    }
    this.receiving = -1

    if (this.refuse !== 0) {
      return this.refuse
    }

    return m.count > this.maxOf(m.missionType) ? MavMissionResult.NO_SPACE : 0
  }

  /**
   * A count: refused, or the vehicle truncates to it and asks for the items.
   *
   * @param m the count
   * @param sender the sender's system
   * @param component the sender's component
   */
  private count(m: MissionCount, sender: number, component: number): void {
    this.counts += 1
    const type = m.missionType
    const refusal = this.countRefusal(m, sender, component)
    if (refusal !== 0) {
      this.ack(refusal, type, sender, component)

      return
    }
    this.truncate(type, m.count)

    if (m.count === 0) {
      this.done(type, sender, component)

      return
    }
    this.receiving = type
    this.fromSystem = sender
    this.fromComponent = component
    this.expected = m.count
    // (ArduPilot asks for item 0 first for every type, home's too: it is received and let go, home being its own; a
    // count of 1 asks once)
    this.nextSeq = 0
    this.ask()
  }

  /**
   * Truncates to the count AT ONCE (the home of a mission is not among the stored items: it is item 0 of the count).
   *
   * @param type the MAV_MISSION_TYPE
   * @param n the count
   */
  private truncate(type: number, n: number): void {
    const own = this.stored.get(type) ?? []
    const keep = type === MavMissionType.MISSION ? Math.max(n - 1, 0) : n
    if (keep < own.length) {
      this.stored.set(type, own.slice(0, keep))
    }
  }

  /**
   * Why an item of an upload is not taken. ArduPilot looks at the seq first (INVALID_SEQUENCE), then at who sends
   * (DENIED): MissionItemProtocol.cpp:272-284.
   *
   * @param m the item
   * @param sender the sender's system
   * @param component the sender's component
   * @returns the MAV_MISSION_RESULT, 0 when it is taken
   */
  private itemProblem(m: MissionItemInt, sender: number, component: number): number {
    if (m.seq !== this.nextSeq) {
      return MavMissionResult.INVALID_SEQUENCE
    }

    return this.isUploader(sender, component) ? 0 : MavMissionResult.DENIED
  }

  /**
   * An item of an upload.
   *
   * @param m the item
   * @param sender the sender's system
   * @param component the sender's component
   */
  private item(m: MissionItemInt, sender: number, component: number): void {
    const type = m.missionType
    if (type !== this.receiving) {
      return
    }
    const problem = this.itemProblem(m, sender, component)
    if (problem !== 0) {
      this.ack(problem, type, sender, component)

      return
    }
    this.write(m, type)
    this.nextSeq += 1

    if (this.nextSeq >= this.expected) {
      this.receiving = -1
      this.done(type, sender, component)

      return
    }
    this.ask()
  }

  /**
   * Writes an item as it comes (item 0 of a mission, home, is let go).
   *
   * @param m the item
   * @param type the MAV_MISSION_TYPE
   */
  private write(m: MissionItemInt, type: number): void {
    if (type === MavMissionType.MISSION && this.nextSeq === 0) {
      return
    }
    const at = type === MavMissionType.MISSION ? this.nextSeq - 1 : this.nextSeq
    this.store(type, at, this.itemFrom(m, type))
  }

  /**
   * Stores an item: one below what the vehicle has is replaced, the next one is appended.
   *
   * @param type the MAV_MISSION_TYPE
   * @param at its place among the stored items
   * @param written the item
   */
  private store(type: number, at: number, written: MissionEntry): void {
    const own = this.stored.get(type) ?? []
    if (at < own.length) {
      own[at] = written
    } else {
      own.push(written)
    }
    this.stored.set(type, own)
  }

  /**
   * An item of the MISSION type whose `current` is 2 or 3 is NOT a part of the protocol (GCS_Common.cpp:987-1012): 2 is
   * a go-to for the guided mode, 3 a change of altitude only; the vehicle acts on it (counted in `guidedItems` and
   * `altitudeItems`) and never stores it, and an upload that is under way is not touched. A go-to is ERROR out of
   * GUIDED (`guided` says whether it is in it); an altitude change is ACCEPTED.
   *
   * @param m the item
   * @param sender the sender's system
   * @param component the sender's component
   */
  private flagged(m: MissionItemInt, sender: number, component: number): void {
    if (m.current === 2) {
      this.guidedItems += 1
      const result = this.guided ? MavMissionResult.ACCEPTED : MavMissionResult.ERROR
      this.ack(result, MavMissionType.MISSION, sender, component)

      return
    }
    this.altitudeItems += 1
    this.ack(MavMissionResult.ACCEPTED, MavMissionType.MISSION, sender, component)
  }

  /**
   * The item as the vehicle writes it: the fence's and the rally's lose their `autocontinue`.
   *
   * @param m the item that came
   * @param type the MAV_MISSION_TYPE
   * @returns the item
   */
  private itemFrom(m: MissionItemInt, type: number): MissionEntry {
    const it = new MissionEntry(m.command, { frame: m.frame, x: m.x, y: m.y, z: m.z })
    it.param1 = m.param1
    it.param2 = m.param2
    it.param3 = m.param3
    it.param4 = m.param4
    it.autocontinue = type === MavMissionType.MISSION ? m.autocontinue : 0

    return it
  }

  /**
   * The end of an upload: the vehicle says ACCEPTED (unless the ack is to be lost).
   *
   * @param type the MAV_MISSION_TYPE
   * @param sender the sender's system
   * @param component the sender's component
   */
  private done(type: number, sender: number, component: number): void {
    this.uploads += 1

    if (type === MavMissionType.MISSION && this.running && this.current >= this.held(type).length) {
      // a mission that was replaced under the vehicle: its place is gone
      this.running = false
      this.complete = true
    }
    this.answerAck(MavMissionResult.ACCEPTED, type, sender, component)
  }

  /** Asks for the next item with the old MISSION_REQUEST, as ArduPilot does. */
  private ask(): void {
    const q = new MissionRequest()
    q.targetSystem = this.fromSystem
    q.targetComponent = this.fromComponent
    q.seq = this.nextSeq
    q.missionType = this.receiving
    this.askedAt = Date.now()
    void this.conn.send(q)
  }

  /**
   * Why a download is refused: an unknown type, or an upload under way.
   *
   * @param type the MAV_MISSION_TYPE
   * @returns the MAV_MISSION_RESULT, 0 when it is answered
   */
  private downloadRefusal(type: number): number {
    if (!knownType(type)) {
      return MavMissionResult.UNSUPPORTED
    }

    return this.receiving >= 0 ? MavMissionResult.DENIED : 0
  }

  /**
   * MISSION_REQUEST_LIST: answered with the count.
   *
   * @param type the MAV_MISSION_TYPE
   * @param sender the sender's system
   * @param component the sender's component
   */
  private list(type: number, sender: number, component: number): void {
    const refusal = this.downloadRefusal(type)
    if (refusal !== 0) {
      this.ack(refusal, type, sender, component)

      return
    }
    const c = new MissionCount()
    c.targetSystem = sender
    c.targetComponent = component
    c.count = this.held(type).length
    c.missionType = type
    void this.conn.send(c)
  }

  /**
   * MISSION_REQUEST_INT: answered with the item.
   *
   * @param seq the item
   * @param type the MAV_MISSION_TYPE
   * @param sender the sender's system
   * @param component the sender's component
   */
  private request(seq: number, type: number, sender: number, component: number): void {
    const refusal = this.downloadRefusal(type)
    if (refusal !== 0) {
      this.ack(refusal, type, sender, component)

      return
    }
    const it = this.held(type)[seq]
    if (it === undefined) {
      // ArduPilot teaches the ground station the real size first (MissionItemProtocol.cpp:160-169), then answers
      // INVALID_SEQUENCE
      this.list(type, sender, component)
      this.ack(MavMissionResult.INVALID_SEQUENCE, type, sender, component)

      return
    }
    const out = this.itemMessage(it, seq, type)
    out.targetSystem = sender
    out.targetComponent = component
    void this.conn.send(out)
  }

  /**
   * Whether `seq` is the item the vehicle is on (a download says so).
   *
   * @param type the MAV_MISSION_TYPE
   * @param seq the item
   * @returns true for the current item of a mission that runs or was set
   */
  private isCurrent(type: number, seq: number): boolean {
    return type === MavMissionType.MISSION && seq === this.current && (this.running || this.current > 0)
  }

  /**
   * The MISSION_ITEM_INT of an item.
   *
   * @param it the item
   * @param seq its place
   * @param type the MAV_MISSION_TYPE
   * @returns the message (without its target)
   */
  private itemMessage(it: MissionEntry, seq: number, type: number): MissionItemInt {
    const out = new MissionItemInt()
    out.seq = seq
    out.frame = it.frame
    out.command = it.command
    out.current = this.isCurrent(type, seq) ? 1 : 0
    out.autocontinue = it.autocontinue
    out.param1 = it.param1
    out.param2 = it.param2
    out.param3 = it.param3
    out.param4 = it.param4
    out.x = it.x
    out.y = it.y
    out.z = it.z
    out.missionType = type

    return out
  }

  /**
   * Whether someone else is uploading items of the type.
   *
   * @param type the MAV_MISSION_TYPE
   * @param sender the sender's system
   * @param component the sender's component
   * @returns true when another sender uploads
   */
  private otherUploading(type: number, sender: number, component: number): boolean {
    return this.receiving === type && !this.isUploader(sender, component)
  }

  /**
   * Whether the vehicle is armed and flies its mission: AP_Mission::clear refuses then.
   *
   * @param type the MAV_MISSION_TYPE
   * @returns true when a clear of the type is refused for it
   */
  private fliesMission(type: number): boolean {
    return type === MavMissionType.MISSION && this.isArmed() && this.running
  }

  /**
   * The acks that refuse a clear (none when it is done).
   *
   * @param type the MAV_MISSION_TYPE
   * @param sender the sender's system
   * @param component the sender's component
   * @returns the MAV_MISSION_RESULTs to send
   */
  private clearRefusals(type: number, sender: number, component: number): number[] {
    if (!knownType(type)) {
      return [MavMissionResult.UNSUPPORTED]
    }
    if (this.otherUploading(type, sender, component)) {
      // someone else is uploading: the clear does not cancel it. ArduPilot answers DENIED (cancel_upload) and, as the
      // clear then did not succeed, ERROR as well (MissionItemProtocol.cpp:32-39, 57-67)
      return [MavMissionResult.DENIED, MavMissionResult.ERROR]
    }

    return this.fliesMission(type) ? [MavMissionResult.ERROR] : []
  }

  /**
   * MISSION_CLEAR_ALL of one type.
   *
   * @param type the MAV_MISSION_TYPE
   * @param sender the sender's system
   * @param component the sender's component
   */
  private clear(type: number, sender: number, component: number): void {
    const refusals = this.clearRefusals(type, sender, component)
    for (const result of refusals) {
      this.ack(result, type, sender, component)
    }

    if (refusals.length > 0) {
      return
    }
    this.receiving = -1
    this.stored.set(type, [])

    if (type === MavMissionType.MISSION) {
      this.resetFlight()
    }
    this.answerAck(MavMissionResult.ACCEPTED, type, sender, component)
  }

  /** The flight of a mission that was cleared: nothing current, reached or running. */
  private resetFlight(): void {
    this.current = 0
    this.reached = -1
    this.running = false
    this.complete = false
  }

  /**
   * Whether the ack that goes out now is to be lost (`swallowAcks`, counted down).
   *
   * @returns true when lost
   */
  private swallowed(): boolean {
    if (this.swallowAcks > 0) {
      this.swallowAcks -= 1

      return true
    }

    return false
  }

  /**
   * An ack that may be lost (`swallowAcks`).
   *
   * @param result the MAV_MISSION_RESULT
   * @param type the MAV_MISSION_TYPE
   * @param sender the sender's system
   * @param component the sender's component
   */
  private answerAck(result: number, type: number, sender: number, component: number): void {
    if (!this.swallowed()) {
      this.ack(result, type, sender, component)
    }
  }

  /**
   * Sends a MISSION_ACK.
   *
   * @param result the MAV_MISSION_RESULT
   * @param type the MAV_MISSION_TYPE
   * @param sender the sender's system
   * @param component the sender's component
   */
  private ack(result: number, type: number, sender: number, component: number): void {
    const a = new MissionAck()
    a.targetSystem = sender
    a.targetComponent = component
    a.type = result
    a.missionType = type
    void this.conn.send(a)
  }

  /**
   * Whether the mission has an item `seq`.
   *
   * @param seq the item
   * @returns true when it has
   */
  private hasItem(seq: number): boolean {
    return seq >= 0 && seq < this.held(MavMissionType.MISSION).length
  }

  /**
   * DO_SET_MISSION_CURRENT: moves to an item that exists (FAILED when it does not).
   *
   * @param seq the item
   * @param reset whether a finished mission starts again
   */
  private setCurrentCommand(seq: number, reset: boolean): void {
    this.setCurrents += 1
    const ack = new CommandAck()
    ack.command = MavCmd.DO_SET_MISSION_CURRENT
    ack.result = MavResult.FAILED

    if (this.hasItem(seq)) {
      this.moveTo(seq, reset)
      ack.result = MavResult.ACCEPTED
    }
    if (!this.swallowed()) {
      void this.conn.send(ack)
    }
  }

  /**
   * MISSION_SET_CURRENT: moves to an item that exists (nothing when it does not).
   *
   * @param seq the item
   */
  private setCurrentMessage(seq: number): void {
    if (this.hasItem(seq)) {
      this.moveTo(seq, false)
    }
  }

  /**
   * Makes `seq` the current item (a finished mission starts again when `reset`, else it is paused there), and says so.
   *
   * @param seq the item
   * @param reset whether a finished mission starts again
   */
  private moveTo(seq: number, reset: boolean): void {
    this.current = seq

    if (this.complete && reset) {
      this.complete = false
      this.running = true
    }
    this.sendCurrent()
  }

  /**
   * The MISSION_STATE.
   *
   * @param total how many items the mission has, home included
   * @returns the state
   */
  private stateOf(total: number): number {
    if (total < 2) {
      return STATE_NO_MISSION
    }
    if (this.complete) {
      return STATE_COMPLETE
    }

    return this.running ? STATE_ACTIVE : STATE_NOT_STARTED
  }

  /** Sends MISSION_CURRENT. */
  private sendCurrent(): void {
    const total = this.held(MavMissionType.MISSION).length
    const c = new MissionCurrent()
    c.seq = this.current
    // (the total does not count home; 65535: no mission)
    c.total = total > 1 ? total - 1 : 65535
    c.missionState = this.stateOf(total)
    void this.conn.send(c)
  }
}
