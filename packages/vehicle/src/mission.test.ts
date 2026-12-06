import { expect, it } from 'vitest'
import {
  CommandAck, CommandLong, MavCmd, MavFrame, MavLinkConnection, MavLinkProtocolV2, MavMissionResult, MavMissionType,
  MavResult, MemoryStream, MissionAck, MissionClearAll, MissionCount, MissionCurrent, MissionItemInt, MissionItemReached,
  MissionRequest, MissionRequestInt, MissionRequestList, MissionSetCurrent, delay,
  type MavLinkData, type Received,
} from '@flight-deck/mavlink'
import {
  MissionClient, MissionEntry, MissionError, MissionProgress, firstDifference, missionResultName, sameItem,
} from './mission'

/** A message class and what the vehicle does with one. */
type Handler = [abstract new (...args: never[]) => MavLinkData, (m: MavLinkData) => void]

/**
 * A vehicle that speaks the mission protocol as ArduPilot does (one transfer at a time, request by request, an ack at the
 * end), with the faults a link and a vehicle have switched on by the test.
 */
class Vehicle {
  /** Its connection. */
  readonly conn: MavLinkConnection
  /** What it holds, by MAV_MISSION_TYPE. */
  readonly stored = new Map<number, MissionEntry[]>()
  /** What it was sent, in order, as "COUNT 3", "ITEM 1", "REQUEST_LIST", "REQUEST 2", "CLEAR 0", "ACK 0". */
  heard: string[] = []
  /** The most items it takes (more is NO_SPACE). */
  max = 100
  /** The first answers it does not send (a request for an item, a count, an item for a download): the link lost them. */
  lose = 0
  /** It answers a count with this MAV_MISSION_RESULT instead of starting (0: it starts). */
  refuse = 0
  /** It never answers a clear. */
  deaf = false
  /** It answers a clear with this result (0: ACCEPTED). */
  clearResult = 0
  /** It asks for this seq twice, once more after the first time it is sent. */
  askTwice = -1
  /** It asks for an item that is not there (after the first one). */
  askFor = -1
  /** It accepts the mission right after the count. */
  acceptEarly = false
  /** It does not answer a request for the items at all (a vehicle that went away mid-transfer). */
  silentAfter = -1
  /** It asks with MISSION_REQUEST_INT instead of the old MISSION_REQUEST. */
  useInt = false
  /** The request for this seq is lost once (the link dropped it). */
  dropSeq = -1
  /** It never answers a set of the current item (the command's ack, the message's echo). */
  noAck = false
  /** How many DO_SET_MISSION_CURRENT commands it was sent. */
  commands = 0
  /** How many MISSION_SET_CURRENT messages it was sent. */
  setCurrentMessages = 0
  /** The number it has been told to make current, -1 before. */
  current = -1
  /** The type of the last count. */
  type = 0
  private incoming: MissionEntry[] = []
  private expected = 0
  private receiving = -1
  private readonly handlers: Handler[] = [
    [MissionCount, m => this.onCount(m as MissionCount)],
    [MissionItemInt, m => this.onItem(m as MissionItemInt)],
    [MissionRequestList, m => this.onList(m as MissionRequestList)],
    [MissionRequestInt, m => this.onRequest(m as MissionRequestInt)],
    [MissionClearAll, m => this.onClear(m as MissionClearAll)],
    [MissionAck, m => this.heard.push(`ACK ${(m as MissionAck).type}`)],
    [CommandLong, m => this.onCommand(m as CommandLong)],
    [MissionSetCurrent, m => this.onSetCurrent(m as MissionSetCurrent)],
  ]

  /**
   * A vehicle on one end of a pipe.
   *
   * @param stream its end
   */
  constructor(stream: MemoryStream) {
    this.conn = new MavLinkConnection(stream, { protocol: new MavLinkProtocolV2(1, 1) })
    this.conn.on(r => this.take(r))
    void this.conn.run()
  }

  /** Closes its connection. */
  close(): void {
    this.conn.close()
  }

  /**
   * What it holds of a type.
   *
   * @param type the MAV_MISSION_TYPE
   * @returns the items
   */
  holds(type: number): MissionEntry[] {
    return this.stored.get(type) ?? []
  }

  /**
   * Handles a message.
   *
   * @param r the message
   */
  private take(r: Received): void {
    const m = r.message
    const handler = this.handlers.find(([kind]) => m instanceof kind)
    if (handler && m) {
      handler[1](m)
    }
  }

  /**
   * MISSION_SET_CURRENT: makes the item current and says so, unless it doesn't answer.
   *
   * @param m the message
   */
  private onSetCurrent(m: MissionSetCurrent): void {
    this.setCurrentMessages += 1

    if (!this.noAck) {
      this.current = m.seq
      this.announce(this.current)
    }
  }

  /**
   * The start of an upload.
   *
   * @param m the MISSION_COUNT
   */
  private onCount(m: MissionCount): void {
    this.heard.push(`COUNT ${m.count}`)
    this.type = m.missionType
    const refusal = this.refusalOf(m.count)
    if (refusal !== 0) {
      this.ack(refusal, m.missionType)

      return
    }
    this.incoming = []
    this.expected = m.count
    this.receiving = m.missionType
    this.begin(m.count, m.missionType)
  }

  /**
   * How it answers a count.
   *
   * @param count the count
   * @returns the MAV_MISSION_RESULT it refuses with, or 0
   */
  private refusalOf(count: number): number {
    if (this.refuse !== 0) {
      return this.refuse
    }

    return count > this.max ? MavMissionResult.NO_SPACE : 0
  }

  /**
   * Starts taking a transfer.
   *
   * @param count the count
   * @param type the MAV_MISSION_TYPE
   */
  private begin(count: number, type: number): void {
    if (count === 0) {
      this.finish()
    } else if (this.acceptEarly) {
      this.ack(MavMissionResult.ACCEPTED, type)
    } else {
      this.request(0)
    }
  }

  /**
   * An item of an upload.
   *
   * @param m the MISSION_ITEM_INT
   */
  private onItem(m: MissionItemInt): void {
    this.heard.push(`ITEM ${m.seq}`)

    if (this.receiving < 0) {
      return
    }
    if (m.seq !== this.incoming.length) {
      // ArduPilot: an item that is not the one it asked for is answered with INVALID_SEQUENCE, and the transfer goes on
      this.ack(MavMissionResult.INVALID_SEQUENCE, this.receiving)

      return
    }
    const item = new MissionEntry(m.command, { frame: m.frame, x: m.x, y: m.y, z: m.z })
    item.param1 = m.param1
    item.param2 = m.param2
    item.param3 = m.param3
    item.param4 = m.param4
    item.autocontinue = m.autocontinue
    this.incoming.push(item)

    if (this.incoming.length === this.expected) {
      this.finish()
    } else {
      this.request(this.incoming.length)
    }
  }

  /** Stores what came and accepts it. */
  private finish(): void {
    this.stored.set(this.receiving, this.incoming)
    const t = this.receiving
    this.receiving = -1
    this.ack(MavMissionResult.ACCEPTED, t)
  }

  /**
   * Whether the request for `seq` is not sent (a silent vehicle, a lost one).
   *
   * @param seq the item
   * @returns true when it is not
   */
  private dropped(seq: number): boolean {
    if (this.silentAfter >= 0 && seq >= this.silentAfter) {
      return true
    }
    if (this.lose > 0) {
      this.lose -= 1

      return true
    }

    return false
  }

  /**
   * Asks for item `seq`.
   *
   * @param seq the item
   */
  private request(seq: number): void {
    if (this.dropped(seq)) {
      return
    }
    if (this.dropSeq === seq) {
      this.dropSeq = -1
      // the vehicle's own timeout asks again (ArduPilot does, about every second)
      setTimeout(() => this.send(this.requestMessage(seq, this.receiving)), 150)

      return
    }
    this.send(this.requestMessage(seq, this.receiving))
    this.extraRequests(seq)
  }

  /**
   * The requests a faulty vehicle sends besides: one asked twice, one beyond the count.
   *
   * @param seq the item just asked for
   */
  private extraRequests(seq: number): void {
    if (this.askTwice === seq) {
      this.askTwice = -1
      this.send(this.requestMessage(seq, this.receiving))
    }
    if (this.askFor >= 0 && seq === 1) {
      this.send(this.requestMessage(this.askFor, this.receiving))
    }
  }

  /**
   * What the vehicle asks with: the OLD MISSION_REQUEST, as ArduPilot does (MISSION_REQUEST_INT when `useInt`).
   *
   * @param seq the item
   * @param type the MAV_MISSION_TYPE
   * @returns the message
   */
  private requestMessage(seq: number, type: number): MavLinkData {
    const m = this.useInt ? new MissionRequestInt() : new MissionRequest()
    m.targetSystem = 255
    m.targetComponent = 190
    m.seq = seq
    m.missionType = type

    return m
  }

  /**
   * The start of a download: the count.
   *
   * @param r the MISSION_REQUEST_LIST
   */
  private onList(r: MissionRequestList): void {
    this.heard.push('REQUEST_LIST')

    if (this.lose > 0) {
      this.lose -= 1

      return
    }
    const m = new MissionCount()
    m.targetSystem = 255
    m.targetComponent = 190
    m.count = this.holds(r.missionType).length
    m.missionType = r.missionType
    this.send(m)
  }

  /**
   * A request for an item of a download.
   *
   * @param r the MISSION_REQUEST_INT
   */
  private onRequest(r: MissionRequestInt): void {
    this.heard.push(`REQUEST ${r.seq}`)

    if (this.lose > 0) {
      this.lose -= 1

      return
    }
    const items = this.holds(r.missionType)
    if (r.seq >= items.length) {
      this.ack(MavMissionResult.INVALID_SEQUENCE, r.missionType)

      return
    }
    this.send(this.itemMessage(items[r.seq]!, r.seq, r.missionType))
  }

  /**
   * The MISSION_ITEM_INT of a stored item.
   *
   * @param item the item
   * @param seq its seq
   * @param type the MAV_MISSION_TYPE
   * @returns the message
   */
  private itemMessage(item: MissionEntry, seq: number, type: number): MissionItemInt {
    const m = new MissionItemInt()
    m.targetSystem = 255
    m.targetComponent = 190
    m.seq = seq
    m.frame = item.frame
    m.command = item.command
    m.current = seq === this.current ? 1 : 0
    m.autocontinue = item.autocontinue
    m.param1 = item.param1
    m.param2 = item.param2
    m.param3 = item.param3
    m.param4 = item.param4
    m.x = item.x
    m.y = item.y
    m.z = item.z
    m.missionType = type

    return m
  }

  /**
   * A clear.
   *
   * @param m the MISSION_CLEAR_ALL
   */
  private onClear(m: MissionClearAll): void {
    this.heard.push(`CLEAR ${m.missionType}`)

    if (this.deaf) {
      return
    }
    if (this.clearResult !== 0) {
      this.ack(this.clearResult, m.missionType)

      return
    }
    this.stored.set(m.missionType, [])
    this.ack(MavMissionResult.ACCEPTED, m.missionType)
  }

  /**
   * A command: DO_SET_MISSION_CURRENT is acked and announced, unless it doesn't answer.
   *
   * @param m the COMMAND_LONG
   */
  private onCommand(m: CommandLong): void {
    if (m.command !== MavCmd.DO_SET_MISSION_CURRENT) {
      return
    }
    this.commands += 1

    if (this.noAck) {
      return
    }
    this.current = Math.trunc(m.param1)
    const a = new CommandAck()
    a.command = m.command
    a.result = MavResult.ACCEPTED
    this.send(a)
    this.announce(this.current)
  }

  /**
   * Sends MISSION_CURRENT.
   *
   * @param seq the item it is on
   */
  announce(seq: number): void {
    const c = new MissionCurrent()
    c.seq = seq
    c.total = 3
    c.missionState = 3
    this.send(c)
  }

  /**
   * Sends MISSION_ITEM_REACHED.
   *
   * @param seq the item reached
   */
  reach(seq: number): void {
    const m = new MissionItemReached()
    m.seq = seq
    this.send(m)
  }

  /**
   * Sends MISSION_ACK.
   *
   * @param result the MAV_MISSION_RESULT
   * @param type the MAV_MISSION_TYPE
   */
  private ack(result: number, type: number): void {
    const a = new MissionAck()
    a.targetSystem = 255
    a.targetComponent = 190
    a.type = result
    a.missionType = type
    this.send(a)
  }

  /**
   * Sends a message.
   *
   * @param m the message
   */
  private send(m: MavLinkData): void {
    void this.conn.send(m)
  }
}

/** A vehicle, a ground station and a mission client between them. */
class Rig {
  /** The vehicle. */
  readonly vehicle: Vehicle
  /** The ground station's connection. */
  readonly gcs: MavLinkConnection
  /** The client. */
  readonly client: MissionClient

  /**
   * A rig.
   *
   * @param timeoutMs the client's timeout
   * @param retries the client's retries
   */
  constructor(timeoutMs = 120, retries = 2) {
    const [a, b] = MemoryStream.pair()
    this.vehicle = new Vehicle(b)
    this.gcs = new MavLinkConnection(a, { protocol: new MavLinkProtocolV2(255, 190) })
    this.client = new MissionClient(this.gcs, { system: 1, component: 1 }, { timeoutMs, retries })
    void this.gcs.run()
  }

  /** Closes both ends. */
  close(): void {
    this.vehicle.close()
    this.gcs.close()
  }
}

/**
 * A waypoint at (lat, lon) in degrees, 20 m above home.
 *
 * @param lat the latitude
 * @param lon the longitude
 * @returns the item
 */
function waypoint(lat: number, lon: number): MissionEntry {
  const position = { frame: MavFrame.GLOBAL_RELATIVE_ALT_INT, x: Math.trunc(lat * 1e7), y: Math.trunc(lon * 1e7), z: 20 }
  const item = new MissionEntry(16, position)
  item.param1 = 0.5

  return item
}

/**
 * Home, a takeoff and a waypoint: the three items of a small mission.
 *
 * @returns the items
 */
function threeItems(): MissionEntry[] {
  return [
    waypoint(52.0, 21.0),
    new MissionEntry(22, { frame: MavFrame.GLOBAL_RELATIVE_ALT_INT, x: 0, y: 0, z: 10 }),
    waypoint(52.001, 21.001),
  ]
}

/**
 * The MissionError a transfer fails with.
 *
 * @param work the transfer
 * @returns the error, or null when it went
 */
async function failureOf(work: Promise<unknown>): Promise<MissionError | null> {
  try {
    await work
  } catch (error) {
    if (error instanceof MissionError) {
      return error
    }
    throw error
  }

  return null
}

/**
 * The code a transfer fails with.
 *
 * @param work the transfer
 * @returns the code, `OTHER` for an error that is no MissionError, "" when it went
 */
async function codeOf(work: Promise<unknown>): Promise<string> {
  try {
    await work
  } catch (error) {
    return error instanceof MissionError ? error.code : 'OTHER'
  }

  return ''
}

it('answers an upload request by request and reports its progress', async () => {
  const rig = new Rig()
  const seen: string[] = []
  rig.client.progress = (done, total) => {
    seen.push(`${done}/${total}`)
  }
  await rig.client.upload(threeItems())
  const held = rig.vehicle.holds(MavMissionType.MISSION)
  const heard = rig.vehicle.heard.join(',')
  rig.close()
  expect(heard).toBe('COUNT 3,ITEM 0,ITEM 1,ITEM 2')
  expect(held.length).toBe(3)
  expect(firstDifference(held, threeItems())).toBe(-1)
  expect(seen.join(',')).toBe('1/3,2/3,3/3')
})

it('refuses an empty upload (it is no clear) and sends nothing', async () => {
  const rig = new Rig()
  await rig.client.upload(threeItems())
  rig.vehicle.heard = []
  const code = await codeOf(rig.client.upload([]))
  const heard = rig.vehicle.heard.length
  const held = rig.vehicle.holds(MavMissionType.MISSION).length
  rig.close()
  expect(code).toBe('INVALID_VALUE')
  expect(heard).toBe(0)
  expect(held).toBe(3)
})

it('downloads every item and ends with the ack', async () => {
  const rig = new Rig()
  await rig.client.upload(threeItems())
  rig.vehicle.current = 1
  rig.vehicle.heard = []
  const seen: string[] = []
  rig.client.progress = (done, total) => {
    seen.push(`${done}/${total}`)
  }
  const got = await rig.client.download()
  // (the final ack is on its way when `download` returns: it reaches the vehicle a few ticks later)
  await delay(20)
  const heard = rig.vehicle.heard.join(',')
  rig.close()
  expect(heard).toBe('REQUEST_LIST,REQUEST 0,REQUEST 1,REQUEST 2,ACK 0')
  expect(firstDifference(got, threeItems())).toBe(-1)
  expect(got[1]!.current).toBe(1)
  expect(got[0]!.current).toBe(0)
  expect(seen.join(',')).toBe('1/3,2/3,3/3')
})

it('downloads nothing from an empty vehicle and acknowledges it', async () => {
  const rig = new Rig()
  const got = await rig.client.download()
  // (the final ack is on its way when `download` returns: it reaches the vehicle a few ticks later)
  await delay(20)
  const heard = rig.vehicle.heard.join(',')
  rig.close()
  expect(got.length).toBe(0)
  expect(heard).toBe('REQUEST_LIST,ACK 0')
})

it('keeps mission, fence and rally apart', async () => {
  const rig = new Rig()
  await rig.client.upload(threeItems(), MavMissionType.MISSION)
  await rig.client.upload([waypoint(52.0, 21.0)], MavMissionType.FENCE)
  const fence = await rig.client.download(MavMissionType.FENCE)
  const rally = await rig.client.download(MavMissionType.RALLY)
  const mission = rig.vehicle.holds(MavMissionType.MISSION).length
  rig.close()
  expect(fence.length).toBe(1)
  expect(rally.length).toBe(0)
  expect(mission).toBe(3)
})

it('turns a refusal into an error that carries the vehicle\'s result', async () => {
  const rig = new Rig()
  rig.vehicle.max = 2
  const e = await failureOf(rig.client.upload(threeItems()))
  const heard = rig.vehicle.heard.join(',')
  rig.close()
  expect(e?.code).toBe('NO_SPACE')
  expect(e?.result).toBe(MavMissionResult.NO_SPACE)
  expect(heard).toBe('COUNT 3')
  expect(missionResultName(MavMissionResult.DENIED)).toBe('DENIED')
  expect(missionResultName(99)).toBe('RESULT_99')
})

it('asks again with the count when no request comes', async () => {
  const rig = new Rig()
  rig.vehicle.lose = 1
  await rig.client.upload(threeItems())
  const heard = rig.vehicle.heard.join(',')
  rig.close()
  expect(heard).toBe('COUNT 3,COUNT 3,ITEM 0,ITEM 1,ITEM 2')
})

it('waits for the vehicle to ask again when a request is lost, and sends nothing it was not asked for', async () => {
  const rig = new Rig()
  rig.vehicle.dropSeq = 1
  await rig.client.upload(threeItems())
  const heard = rig.vehicle.heard.join(',')
  rig.close()
  expect(heard).toBe('COUNT 3,ITEM 0,ITEM 1,ITEM 2')
})

it('times out after the retries when the vehicle never answers', async () => {
  const rig = new Rig(60, 2)
  rig.vehicle.silentAfter = 0
  const code = await codeOf(rig.client.upload(threeItems()))
  const heard = rig.vehicle.heard.join(',')
  rig.close()
  expect(code).toBe('TIMEOUT')
  expect(heard).toBe('COUNT 3,COUNT 3,COUNT 3')
})

it('answers a request asked twice by its seq, twice', async () => {
  const rig = new Rig()
  rig.vehicle.askTwice = 1
  await rig.client.upload(threeItems())
  const heard = rig.vehicle.heard.join(',')
  const held = rig.vehicle.holds(MavMissionType.MISSION).length
  rig.close()
  expect(heard).toBe('COUNT 3,ITEM 0,ITEM 1,ITEM 1,ITEM 2')
  expect(held).toBe(3)
})

it('answers a vehicle that asks with MISSION_REQUEST_INT as well as one that asks with MISSION_REQUEST', async () => {
  const rig = new Rig()
  rig.vehicle.useInt = true
  await rig.client.upload(threeItems())
  const held = rig.vehicle.holds(MavMissionType.MISSION).length
  rig.close()
  expect(held).toBe(3)
})

it('treats a request beyond the count as a protocol error', async () => {
  const rig = new Rig()
  rig.vehicle.askFor = 7
  const code = await codeOf(rig.client.upload(threeItems()))
  rig.close()
  expect(code).toBe('PROTOCOL')
})

it('treats an accept before the last item as a protocol error', async () => {
  const rig = new Rig()
  rig.vehicle.acceptEarly = true
  const code = await codeOf(rig.client.upload(threeItems()))
  rig.close()
  expect(code).toBe('PROTOCOL')
})

it('asks again in a download for what does not come', async () => {
  const rig = new Rig()
  await rig.client.upload(threeItems())
  rig.vehicle.heard = []
  rig.vehicle.lose = 1
  const got = await rig.client.download()
  // (the final ack is on its way when `download` returns: it reaches the vehicle a few ticks later)
  await delay(20)
  const heard = rig.vehicle.heard.join(',')
  rig.close()
  expect(got.length).toBe(3)
  expect(heard).toBe('REQUEST_LIST,REQUEST_LIST,REQUEST 0,REQUEST 1,REQUEST 2,ACK 0')
})

it('refuses a count above the most it takes and asks for no item', async () => {
  const [a, b] = MemoryStream.pair()
  const vehicle = new Vehicle(b)
  vehicle.max = 1000
  const gcs = new MavLinkConnection(a, { protocol: new MavLinkProtocolV2(255, 190) })
  const client = new MissionClient(gcs, { system: 1, component: 1 }, { timeoutMs: 120, retries: 1, maxItems: 2 })
  void gcs.run()
  await new MissionClient(gcs, { system: 1, component: 1 }, { timeoutMs: 120 }).upload(threeItems())
  vehicle.heard = []
  const code = await codeOf(client.download())
  const heard = vehicle.heard.join(',')
  vehicle.close()
  gcs.close()
  expect(code).toBe('TOO_MANY')
  expect(heard).toBe('REQUEST_LIST')
})

it('sends a clear once and is done when it is acknowledged', async () => {
  const rig = new Rig()
  await rig.client.upload(threeItems())
  rig.vehicle.heard = []
  await rig.client.clear()
  const heard = rig.vehicle.heard.join(',')
  const held = rig.vehicle.holds(MavMissionType.MISSION).length
  rig.close()
  expect(heard).toBe('CLEAR 0')
  expect(held).toBe(0)
})

it('never sends a clear again, and says it is not known whether it cleared', async () => {
  const rig = new Rig(80, 3)
  rig.vehicle.deaf = true
  const e = await failureOf(rig.client.clear())
  // (what was sent by the time the wait is over; a later send would show up here too)
  await delay(200)
  const heard = rig.vehicle.heard.join(',')
  rig.close()
  expect(e?.code).toBe('TIMEOUT')
  expect(e?.message.includes('not known')).toBe(true)
  expect(heard).toBe('CLEAR 0')
})

it('turns a refused clear into an error with the vehicle\'s result', async () => {
  const rig = new Rig()
  rig.vehicle.clearResult = MavMissionResult.ERROR
  const code = await codeOf(rig.client.clear(MavMissionType.RALLY))
  const heard = rig.vehicle.heard.join(',')
  rig.close()
  expect(code).toBe('ERROR')
  expect(heard).toBe('CLEAR 2')
})

it('is busy for a second transfer of the same type and sends nothing for it', async () => {
  const rig = new Rig()
  rig.vehicle.silentAfter = 0
  const first = failureOf(rig.client.upload(threeItems()))
  await delay(20)
  const sentBefore = rig.vehicle.heard.length
  const second = await codeOf(rig.client.upload(threeItems()))
  const download = await codeOf(rig.client.download())
  const clear = await codeOf(rig.client.clear(MavMissionType.MISSION))
  const sentAfter = rig.vehicle.heard.length
  // another type may go on at the same time
  const other = await codeOf(rig.client.clear(MavMissionType.FENCE))
  const firstCode = (await first)?.code
  rig.close()
  expect(second).toBe('BUSY')
  expect(download).toBe('BUSY')
  expect(clear).toBe('BUSY')
  expect(sentAfter).toBe(sentBefore)
  expect(other).toBe('')
  expect(firstCode).toBe('TIMEOUT')
})

it('frees the type when a transfer ends in an error', async () => {
  const rig = new Rig(60, 0)
  rig.vehicle.silentAfter = 0
  const failed = await codeOf(rig.client.upload(threeItems()))
  rig.vehicle.silentAfter = -1
  await rig.client.upload(threeItems())
  rig.close()
  expect(failed).toBe('TIMEOUT')
})

it('ends on a cancel and sends nothing more', async () => {
  const [a, b] = MemoryStream.pair()
  const vehicle = new Vehicle(b)
  vehicle.silentAfter = 0
  const gcs = new MavLinkConnection(a, { protocol: new MavLinkProtocolV2(255, 190) })
  const stop = new AbortController()
  const client = new MissionClient(gcs, { system: 1, component: 1 }, { timeoutMs: 100, retries: 5, signal: stop.signal })
  void gcs.run()
  setTimeout(() => stop.abort(), 30)
  const code = await codeOf(client.upload(threeItems()))
  await delay(300)
  const heard = vehicle.heard.join(',')
  vehicle.close()
  gcs.close()
  expect(code).toBe('ABORTED')
  expect(heard).toBe('COUNT 3')
})

it('refuses an item that cannot go on the wire before it sends anything', async () => {
  const rig = new Rig()
  const bad = threeItems()
  bad[2]!.command = 70000
  const code = await codeOf(rig.client.upload(bad))
  const badFrame = threeItems()
  badFrame[1]!.frame = 256
  const frame = await codeOf(rig.client.upload(badFrame))
  const type = await codeOf(rig.client.upload(threeItems(), 3))
  const typeAll = await codeOf(rig.client.upload(threeItems(), MavMissionType.ALL))
  // (ArduPilot has no answer for the type 255: each type is cleared by its own call)
  const clearAll = await codeOf(rig.client.clear(MavMissionType.ALL))
  const heard = rig.vehicle.heard.length
  rig.close()
  expect([code, frame, type, typeAll, clearAll].join(',')).toBe(Array(5).fill('INVALID_VALUE').join(','))
  expect(heard).toBe(0)
})

it('refuses an item whose current is 2 or 3 (an order to a flying vehicle) before it sends anything', async () => {
  // ArduPilot takes an item of the mission whose `current` is 2 or 3 for an order to a flying vehicle (a go-to, a change
  // of altitude) and does not store it: it must never travel as a part of a mission
  const rig = new Rig()
  const guided = threeItems()
  guided[1]!.current = 2
  const altitude = threeItems()
  altitude[2]!.current = 3
  const codes = [await codeOf(rig.client.upload(guided)), await codeOf(rig.client.upload(altitude))]
  const heard = rig.vehicle.heard.length
  const one = threeItems()
  one[0]!.current = 1
  await rig.client.upload(one)
  rig.close()
  expect(codes.join(',')).toBe('INVALID_VALUE,INVALID_VALUE')
  expect(heard).toBe(0)
})

it('refuses a NaN, an infinity or a place off the globe before it sends the count', async () => {
  const rig = new Rig()
  const nan = threeItems()
  nan[1]!.param2 = Number.NaN
  const infinite = threeItems()
  infinite[2]!.z = Number.POSITIVE_INFINITY
  const north = threeItems()
  north[0]!.x = 900000001
  const east = threeItems()
  east[2]!.y = -1800000001
  const codes: string[] = []
  for (const items of [nan, infinite, north, east]) {
    // eslint-disable-next-line no-await-in-loop -- one try after the other
    codes.push(await codeOf(rig.client.upload(items)))
  }
  const heard = rig.vehicle.heard.length
  // (x and y are not a place in the frame of a command's own: this goes)
  const own = threeItems()
  own[1]!.frame = 2
  own[1]!.y = 2000000000
  await rig.client.upload(own)
  rig.close()
  expect(codes.join(',')).toBe('INVALID_VALUE,INVALID_VALUE,INVALID_VALUE,INVALID_VALUE')
  expect(heard).toBe(0)
})

/**
 * Uploads items with NaN where ArduPilot takes it: a NaN yaw on every item of a small mission, then an arc with NaN
 * params 2 to 4.
 *
 * @param rig the rig
 * @returns whether the yaw is NaN still, and how many items the vehicle held after the first upload
 */
async function uploadAllowedNans(rig: Rig): Promise<{ stillNan: boolean, held: number }> {
  const yaw = threeItems()
  for (const item of yaw) {
    item.param4 = Number.NaN
  }
  await rig.client.upload(yaw)
  const held = rig.vehicle.holds(MavMissionType.MISSION)
  const stillNan = Number.isNaN(held[2]!.param4)
  const arcPosition = { frame: MavFrame.GLOBAL_RELATIVE_ALT_INT, x: 520000000, y: 210000000, z: 20 }
  const arc = [waypoint(52.0, 21.0), new MissionEntry(36, arcPosition)]
  arc[1]!.param2 = Number.NaN
  arc[1]!.param3 = Number.NaN
  arc[1]!.param4 = Number.NaN
  await rig.client.upload(arc)

  return { stillNan, held: held.length }
}

/**
 * Missions with a NaN or an infinity ArduPilot refuses: a NaN yaw where the vehicle does not take it (a jump, 177),
 * param3 of a waypoint, param2 of VTOL land, an infinite yaw anywhere.
 *
 * @returns the missions
 */
function refusedNans(): MissionEntry[][] {
  const jump = threeItems()
  jump[1] = new MissionEntry(177, { frame: MavFrame.MISSION, x: 0, y: 0, z: 0 })
  jump[1].param4 = Number.NaN
  const third = threeItems()
  third[2]!.param3 = Number.NaN
  const land = threeItems()
  land[2] = new MissionEntry(85, { frame: MavFrame.GLOBAL_RELATIVE_ALT_INT, x: 520000000, y: 210000000, z: 0 })
  land[2].param2 = Number.NaN
  const infinite = threeItems()
  infinite[0]!.param4 = Number.POSITIVE_INFINITY

  return [jump, third, land, infinite]
}

const NAN_YAW = 'takes a NaN yaw where ArduPilot does (waypoint, loiter, land, takeoff, arc, VTOL) and refuses any other NaN '
  + 'or infinity'

it(NAN_YAW, async () => {
  // ArduPilot's nan_mask (AP_Mission::sanity_check_params): param4, the yaw, may be NaN for a waypoint (16), loiter
  // unlimited (17), land (21), takeoff (22) and VTOL takeoff (84); params 2 to 4 for an arc (36); params 3 and 4 for VTOL
  // land (85). QGroundControl plans have a NaN yaw.
  const rig = new Rig()
  const { stillNan, held } = await uploadAllowedNans(rig)
  rig.vehicle.heard = []
  const codes: string[] = []
  for (const items of refusedNans()) {
    // eslint-disable-next-line no-await-in-loop -- one try after the other
    codes.push(await codeOf(rig.client.upload(items)))
  }
  const heard = rig.vehicle.heard.length
  rig.close()
  expect(held).toBe(3)
  expect(stillNan).toBe(true)
  expect(codes.join(',')).toBe('INVALID_VALUE,INVALID_VALUE,INVALID_VALUE,INVALID_VALUE')
  expect(heard).toBe(0)
})

it('leaves no reservation behind a refused clear of the type 255', async () => {
  const rig = new Rig()
  const refused = await codeOf(rig.client.clear(MavMissionType.ALL))
  await rig.client.upload(threeItems(), MavMissionType.MISSION)
  await rig.client.upload(threeItems(), MavMissionType.FENCE)
  await rig.client.upload(threeItems(), MavMissionType.RALLY)
  rig.close()
  expect(refused).toBe('INVALID_VALUE')
})

it('sets the current item once and never again when nothing answers', async () => {
  const rig = new Rig(80, 3)
  rig.vehicle.noAck = true
  const code = await codeOf(rig.client.setCurrent(2))
  const code2 = await codeOf(rig.client.setCurrentMessage(1))
  await delay(200)
  const { commands, setCurrentMessages } = rig.vehicle
  rig.close()
  expect(code).toBe('TIMEOUT')
  expect(code2).toBe('TIMEOUT')
  expect(commands).toBe(1)
  expect(setCurrentMessages).toBe(1)
})

it('sets the current item by the command or by the message', async () => {
  const rig = new Rig()
  const result = await rig.client.setCurrent(2)
  const byCommand = rig.vehicle.current
  await rig.client.setCurrentMessage(1)
  const byMessage = rig.vehicle.current
  const bad = await codeOf(rig.client.setCurrentMessage(70000))
  rig.close()
  expect(result).toBe(MavResult.ACCEPTED)
  expect(byCommand).toBe(2)
  expect(byMessage).toBe(1)
  expect(bad).toBe('INVALID_VALUE')
})

it('reports the current and the reached item until it is stopped', async () => {
  const rig = new Rig()
  const progress = new MissionProgress(rig.gcs, { system: 1, component: 1 })
  const seen: string[] = []
  progress.onCurrent = (current, total, state) => {
    seen.push(`current ${current} of ${total} state ${state}`)
  }

  progress.onReached = seq => {
    seen.push(`reached ${seq}`)
  }
  rig.vehicle.announce(1)
  rig.vehicle.reach(1)
  await delay(60)
  progress.stop()
  rig.vehicle.announce(2)
  await delay(60)
  rig.close()
  expect(seen.join(',')).toBe('current 1 of 3 state 3,reached 1')
  expect(progress.current).toBe(1)
  expect(progress.reached).toBe(1)
  expect(progress.state).toBe(3)
})

it('compares items by what travels, not by the current flag', () => {
  const a = waypoint(52.0, 21.0)
  const b = waypoint(52.0, 21.0)
  b.current = 1
  expect(sameItem(a, b)).toBe(true)
  b.z = 21.0
  expect(sameItem(a, b)).toBe(false)
  const nan = waypoint(52.0, 21.0)
  nan.param2 = Number.NaN
  const nan2 = waypoint(52.0, 21.0)
  nan2.param2 = Number.NaN
  expect(sameItem(nan, nan2)).toBe(true)
  expect(firstDifference([a, a], [a])).toBe(1)
  expect(firstDifference([a, a], [a, waypoint(52.0, 21.0)])).toBe(-1)
})
