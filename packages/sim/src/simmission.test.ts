// The simulated autopilot's missions, fences and rally points (simmission.ts), driven by the real mission client
// (@flight-deck/vehicle's mission.ts): that the simulator does what ArduPilot does (what the SITL tests found out), so
// that a test of something that uses the client needs no SITL.
import { expect, it } from 'vitest'
import {
  MavFrame, MavLinkConnection, MavLinkProtocolV2, MavMissionResult, MavMissionType, MavResult, MemoryStream, MissionAck,
  MissionClearAll, MissionCount, MissionItemInt, MissionRequest, MissionRequestInt, delay, type Received,
} from '@flight-deck/mavlink'
import { MissionClient, MissionEntry, MissionError, MissionProgress, firstDifference } from '@flight-deck/vehicle'
import { SimulatedAutopilot } from './simulator'

/** A simulated vehicle and a ground station with a mission client, on the two ends of a pipe. */
class Rig {
  /** The vehicle. */
  readonly sim: SimulatedAutopilot
  /** The ground station's connection. */
  readonly gcs: MavLinkConnection
  /** The mission client. */
  readonly client: MissionClient
  /** What the vehicle sent the ground station, as "REQUEST 1" (the old request) and "ACK 14" (a MISSION_ACK's result). */
  heard: string[] = []

  /** A rig, running. */
  constructor() {
    const [gcsEnd, vehicleEnd] = MemoryStream.pair()
    this.sim = new SimulatedAutopilot(vehicleEnd)
    this.gcs = new MavLinkConnection(gcsEnd)
    this.client = new MissionClient(this.gcs, { system: 1, component: 1 }, { timeoutMs: 300, retries: 2 })
    this.gcs.on((r: Received) => this.hear(r))
    void this.gcs.run()
    this.sim.start(40)
  }

  /** Stops both ends. */
  close(): void {
    this.sim.stop()
    this.gcs.close()
  }

  /**
   * Notes what the vehicle sent.
   *
   * @param r the message
   */
  private hear(r: Received): void {
    const m = r.message
    if (m instanceof MissionRequest) {
      this.heard.push(`REQUEST ${m.seq}`)
    } else if (m instanceof MissionAck) {
      this.heard.push(`ACK ${m.type}`)
    }
  }
}

/**
 * A waypoint.
 *
 * @param lat degrees
 * @param lon degrees
 * @param alt metres above home
 * @returns the item
 */
function waypoint(lat: number, lon: number, alt: number): MissionEntry {
  return new MissionEntry(16, {
    frame: MavFrame.GLOBAL_RELATIVE_ALT_INT, x: Math.trunc(lat * 10000000), y: Math.trunc(lon * 10000000), z: alt,
  })
}

/**
 * Home (what is sent for item 0 is replaced by the vehicle's own), a takeoff and two waypoints.
 *
 * @returns the items
 */
function fourItems(): MissionEntry[] {
  return [
    waypoint(0, 0, 0),
    new MissionEntry(22, { frame: MavFrame.GLOBAL_RELATIVE_ALT_INT, x: 0, y: 0, z: 10 }),
    waypoint(52.23, 21.01, 20),
    waypoint(52.24, 21.02, 25),
  ]
}

/**
 * How some work ended.
 *
 * @param work the work
 * @returns "" when it went, the code of a MissionError, or "OTHER"
 */
async function codeOf(work: Promise<unknown>): Promise<string> {
  try {
    await work
  } catch (error) {
    return error instanceof MissionError ? error.code : 'OTHER'
  }

  return ''
}

/**
 * A MISSION_COUNT of the MISSION type for vehicle 1/1.
 *
 * @param n the count
 * @returns the message
 */
function countOf(n: number): MissionCount {
  const count = new MissionCount()
  count.targetSystem = 1
  count.targetComponent = 1
  count.count = n
  count.missionType = 0

  return count
}

/**
 * The MISSION_ITEM_INT of `item` as `seq` with the given `current`.
 *
 * @param item the item
 * @param seq its place
 * @param current its `current`
 * @returns the message
 */
function itemOf(item: MissionEntry, seq: number, current: number): MissionItemInt {
  const m = new MissionItemInt()
  m.targetSystem = 1
  m.targetComponent = 1
  m.seq = seq
  m.frame = item.frame
  m.command = item.command
  m.current = current
  m.autocontinue = 1
  m.x = item.x
  m.y = item.y
  m.z = item.z
  m.missionType = 0

  return m
}

/**
 * A MISSION_CLEAR_ALL for vehicle 1/1.
 *
 * @param type the MAV_MISSION_TYPE
 * @returns the message
 */
function clearOf(type: number): MissionClearAll {
  const clear = new MissionClearAll()
  clear.targetSystem = 1
  clear.targetComponent = 1
  clear.missionType = type

  return clear
}

it('holds only home when it is fresh', async () => {
  const rig = new Rig()
  const got = await rig.client.download()
  const fence = await rig.client.download(MavMissionType.FENCE)
  rig.close()
  expect(got.length).toBe(1)
  expect(got[0]?.x).toBe(rig.sim.control.homeLat)
  expect(got[0]?.y).toBe(rig.sim.control.homeLon)
  expect(got[0]?.z).toBe(Math.fround(rig.sim.control.homeAmsl))
  expect(fence.length).toBe(0)
})

it('asks for an upload with the old request and makes the first item its own home', async () => {
  const rig = new Rig()
  await rig.client.upload(fourItems())
  const got = await rig.client.download()
  rig.close()
  expect(rig.heard.filter(h => h.startsWith('REQUEST')).join(',')).toBe('REQUEST 0,REQUEST 1,REQUEST 2,REQUEST 3')
  expect(got.length).toBe(4)
  // the vehicle's own home, not what was sent for item 0
  expect(got[0]?.x).toBe(rig.sim.control.homeLat)
  expect(firstDifference(fourItems(), got)).toBe(0)
  expect(firstDifference(fourItems().slice(1, 4), got.slice(1, 4))).toBe(-1)
  expect(rig.sim.missions.uploads).toBe(1)
})

/**
 * A fence of three vertices (param1 3: the vertices of the polygon).
 *
 * @returns the items
 */
function polygon(): MissionEntry[] {
  const vertices = [
    new MissionEntry(5001, { frame: MavFrame.GLOBAL, x: 521000000, y: 211000000, z: 0 }),
    new MissionEntry(5001, { frame: MavFrame.GLOBAL, x: 521010000, y: 211000000, z: 0 }),
    new MissionEntry(5001, { frame: MavFrame.GLOBAL, x: 521010000, y: 211010000, z: 0 }),
  ]
  for (const v of vertices) {
    v.param1 = 3
  }

  return vertices
}

it('keeps a fence and a rally point apart from the mission, and loses their autocontinue', async () => {
  const rig = new Rig()
  const rally = [new MissionEntry(5100, { frame: MavFrame.GLOBAL_RELATIVE_ALT_INT, x: 521000000, y: 211000000, z: 30 })]
  await rig.client.upload(polygon(), MavMissionType.FENCE)
  await rig.client.upload(rally, MavMissionType.RALLY)
  const fence = await rig.client.download(MavMissionType.FENCE)
  const point = await rig.client.download(MavMissionType.RALLY)
  const mission = await rig.client.download()
  rig.close()
  expect(fence.length).toBe(3)
  expect(fence[2]?.param1).toBe(3)
  expect(fence[0]?.autocontinue).toBe(0)
  expect(point.length).toBe(1)
  expect(point[0]?.autocontinue).toBe(0)
  expect(mission.length).toBe(1)
})

it('answers a count above what it holds with NO_SPACE and truncates nothing for it', async () => {
  const rig = new Rig()
  rig.sim.missions.maxMission = 3
  const code = await codeOf(rig.client.upload(fourItems()))
  const held = rig.sim.missions.held(MavMissionType.MISSION).length
  rig.sim.missions.maxFence = 2
  const fence = await codeOf(
    rig.client.upload([waypoint(1, 1, 1), waypoint(1, 1, 1), waypoint(1, 1, 1)], MavMissionType.FENCE),
  )
  rig.close()
  expect(code).toBe('NO_SPACE')
  // (nothing was truncated by a count that was refused)
  expect(held).toBe(1)
  expect(fence).toBe('NO_SPACE')
})

it('truncates at the count at once, so a stopped upload leaves a mixture', async () => {
  const rig = new Rig()
  await rig.client.upload(fourItems())
  // a count of 3 (home and two) that is never followed: the vehicle already holds only 3, its first two items of the
  // old mission
  await rig.gcs.send(countOf(3))
  await delay(120)
  const held = rig.sim.missions.held(MavMissionType.MISSION)
  rig.close()
  expect(held.length).toBe(3)
  expect(held[1]?.command).toBe(22)
  expect(held[2]?.x).toBe(fourItems()[2]?.x)
})

it('denies a download during an upload and asks again by itself for the item it wants', async () => {
  const rig = new Rig()
  rig.sim.missions.askAgainMs = 150
  await rig.gcs.send(countOf(3))
  await delay(60)
  const denied = await codeOf(rig.client.download())
  // (no item is sent: the vehicle asks again for item 0 by itself)
  await delay(300)
  const asks = rig.heard.filter(h => h === 'REQUEST 0').length
  rig.close()
  expect(denied).toBe('DENIED')
  expect(asks >= 2).toBe(true)
})

it('takes a second upload over the first', async () => {
  const rig = new Rig()
  await rig.client.upload(fourItems())
  // the vehicle holds 4: the client's second upload is asked for again from item 1
  await rig.client.upload(fourItems())
  const { uploads } = rig.sim.missions
  rig.close()
  expect(uploads).toBe(2)
})

it('clears on the ground, and has no type 255', async () => {
  const rig = new Rig()
  await rig.client.upload(fourItems())
  await rig.client.clear()
  const held = rig.sim.missions.held(MavMissionType.MISSION).length
  await rig.gcs.send(clearOf(255))
  await delay(100)
  const last = rig.heard[rig.heard.length - 1]
  rig.close()
  expect(held).toBe(1)
  expect(last).toBe(`ACK ${MavMissionResult.UNSUPPORTED}`)
})

it('refuses a clear while it is armed and flies its mission', async () => {
  const rig = new Rig()
  await rig.client.upload(fourItems())
  await delay(250)
  expect(rig.sim.control.isArmed()).toBe(true)
  expect(rig.sim.missions.start()).toBe(true)
  const code = await codeOf(rig.client.clear())
  const held = rig.sim.missions.held(MavMissionType.MISSION).length
  rig.sim.missions.running = false
  const afterwards = await codeOf(rig.client.clear())
  rig.close()
  expect(code).toBe('ERROR')
  expect(held).toBe(4)
  expect(afterwards).toBe('')
})

it('flies the mission item by item and says which one it is on', async () => {
  const rig = new Rig()
  await rig.client.upload(fourItems())
  const progress = new MissionProgress(rig.gcs, { system: 1, component: 1 })
  const seen: string[] = []
  progress.onCurrent = (current, total, state) => seen.push(`${current}/${total}/${state}`)
  progress.onReached = seq => seen.push(`reached ${seq}`)
  // a mission of only home does not start
  const empty = new Rig()
  expect(empty.sim.missions.start()).toBe(false)
  empty.close()
  expect(rig.sim.missions.start()).toBe(true)
  rig.sim.missions.step()
  rig.sim.missions.step()
  rig.sim.missions.step()
  await delay(100)
  progress.stop()
  const { running } = rig.sim.missions
  rig.close()
  // (the total does not count home; state 3 is active, 5 complete)
  expect(seen.join(',')).toBe('1/3/3,reached 1,2/3/3,reached 2,3/3/3,reached 3,3/3/5')
  expect(running).toBe(false)
})

it('sets the current item, FAILED for one that is not there', async () => {
  const rig = new Rig()
  await rig.client.upload(fourItems())
  rig.sim.missions.start()
  const moved = await rig.client.setCurrent(3)
  const { current } = rig.sim.missions
  const failed = await rig.client.setCurrent(99)
  const commands = rig.sim.missions.setCurrents
  await rig.client.setCurrentMessage(2)
  await delay(100)
  const byMessage = rig.sim.missions.current
  const messages = rig.sim.missions.setCurrentMessages
  rig.close()
  expect(messages).toBe(1)
  expect(moved).toBe(MavResult.ACCEPTED)
  expect(current).toBe(3)
  expect(failed).toBe(MavResult.FAILED)
  expect(commands).toBe(2)
  expect(byMessage).toBe(2)
})

/**
 * The client refuses to send an item with `current` 2 (it would be taken for an order to a vehicle that flies its
 * mission).
 *
 * @param rig the rig
 * @returns the code of the upload, and how many counts the vehicle saw
 */
async function flaggedUpload(rig: Rig): Promise<[string, number]> {
  const flagged = fourItems()
  const [, , third] = flagged
  if (third !== undefined) {
    third.current = 2
  }
  const refused = await codeOf(rig.client.upload(flagged))

  return [refused, rig.sim.missions.counts]
}

it('takes an item with current 2 or 3 for an order and never stores it, and the client sends none', async () => {
  const rig = new Rig()
  const [refused, counts] = await flaggedUpload(rig)
  // the vehicle: an item of `current` 2 is a go-to (ERROR out of GUIDED), 3 a change of altitude (ACCEPTED); neither is
  // stored, and neither touches an upload that is under way
  await rig.client.upload(fourItems())
  await rig.gcs.send(countOf(3))
  await delay(60)
  await rig.gcs.send(itemOf(waypoint(52, 21, 30), 0, 2))
  await rig.gcs.send(itemOf(waypoint(52, 21, 40), 0, 3))
  await delay(100)
  const heard = rig.heard.slice(rig.heard.length - 2).join(',')
  const { missions } = rig.sim
  const stored = missions.held(MavMissionType.MISSION).length
  rig.close()
  expect(refused).toBe('INVALID_VALUE')
  expect(counts).toBe(0)
  expect(heard).toBe(`ACK ${MavMissionResult.ERROR},ACK ${MavMissionResult.ACCEPTED}`)
  expect(missions.guidedItems).toBe(1)
  expect(missions.altitudeItems).toBe(1)
  // (the upload is still waiting for item 0: nothing was stored by the two)
  expect(stored).toBe(3)
  expect(missions.receiving).toBe(0)
})

it('asks once for home when the count is 1, and lets go what is sent for it', async () => {
  const rig = new Rig()
  await rig.gcs.send(countOf(1))
  await delay(60)
  const asked = rig.heard.join(',')
  await rig.gcs.send(itemOf(waypoint(1, 1, 1), 0, 0))
  await delay(60)
  const last = rig.heard[rig.heard.length - 1]
  const held = rig.sim.missions.held(MavMissionType.MISSION)
  rig.close()
  expect(asked).toBe('REQUEST 0')
  expect(last).toBe(`ACK ${MavMissionResult.ACCEPTED}`)
  // (what was sent for home is let go)
  expect(held.length).toBe(1)
  expect(held[0]?.x).toBe(rig.sim.control.homeLat)
})

it('teaches the size and says INVALID_SEQUENCE to a request past the end', async () => {
  const rig = new Rig()
  await rig.client.upload(fourItems())
  const counts: number[] = []
  rig.gcs.on((r: Received) => {
    if (r.message instanceof MissionCount) {
      counts.push(r.message.count)
    }
  })
  rig.heard = []
  const request = new MissionRequestInt()
  request.targetSystem = 1
  request.targetComponent = 1
  request.seq = 9
  request.missionType = 0
  await rig.gcs.send(request)
  await delay(80)
  const heard = rig.heard.join(',')
  rig.close()
  expect(counts.join(',')).toBe('4')
  expect(heard).toBe(`ACK ${MavMissionResult.INVALID_SEQUENCE}`)
})

it('denies a clear from another sender and does not cancel the upload', async () => {
  const rig = new Rig()
  await rig.client.upload(fourItems())
  await rig.gcs.send(countOf(3))
  await delay(60)
  rig.heard = []
  // (from system 77: the other sender)
  await rig.gcs.stream.write(new MavLinkProtocolV2(77, 190).serialize(clearOf(0), 0))
  await delay(80)
  const heard = rig.heard.join(',')
  const { receiving } = rig.sim.missions
  const held = rig.sim.missions.held(MavMissionType.MISSION).length
  rig.close()
  expect(heard).toBe(`ACK ${MavMissionResult.DENIED},ACK ${MavMissionResult.ERROR}`)
  expect(receiving).toBe(0)
  // (the truncation of the upload that is under way, not of the clear)
  expect(held).toBe(3)
})

it('clears when the ack of the clear is lost, and the client never sends it again', async () => {
  const rig = new Rig()
  await rig.client.upload(fourItems())
  rig.sim.missions.swallowAcks = 1
  const code = await codeOf(rig.client.clear())
  await delay(400)
  const held = rig.sim.missions.held(MavMissionType.MISSION).length
  const { clears } = rig.sim.missions
  rig.close()
  // the vehicle cleared, the answer was lost: unknown to the client, and nothing sent again (ONE MISSION_CLEAR_ALL came)
  expect(code).toBe('TIMEOUT')
  expect(held).toBe(1)
  expect(clears).toBe(1)
})

it('counts the clear and the set-current that came to a deaf vehicle, which does nothing with them', async () => {
  const rig = new Rig()
  await rig.client.upload(fourItems())
  rig.sim.missions.deaf = true
  const code = await codeOf(rig.client.clear())
  const unknown = await codeOf(rig.client.setCurrentMessage(2))
  await delay(400)
  const { clears } = rig.sim.missions
  const messages = rig.sim.missions.setCurrentMessages
  // (a deaf vehicle does nothing with them)
  const held = rig.sim.missions.held(MavMissionType.MISSION).length
  rig.close()
  // the vehicle heard nothing it answered: the client never gets an answer, and sent the clear ONCE (a resend would
  // make it 2)
  expect(code).toBe('TIMEOUT')
  expect(unknown).not.toBe('')
  expect(clears).toBe(1)
  expect(messages).toBe(1)
  expect(held).toBe(4)
})
