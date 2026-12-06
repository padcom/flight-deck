// RC_CHANNELS, the monitor of the vehicle's, and the extremes of the channels.
import { MavDataStream, MavLinkConnection, MemoryStream, RcChannels, RequestDataStream, delay } from '@flight-deck/mavlink'
import { RcExtremes, RcMonitor, type RcReading, rcReadingOf } from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { SimulatedAutopilot } from './simulator'

/**
 * A reading of these pulses.
 *
 * @param pulses the pulses
 * @returns the reading
 */
function reading(pulses: number[]): RcReading {
  return { timeBootMs: 0, count: pulses.length, pulses, rssi: 100 }
}

/**
 * A simulated autopilot and a ground station connected to it, the ground station running.
 *
 * @returns the two
 */
function connect(): { sim: SimulatedAutopilot, gcs: MavLinkConnection } {
  const [gcsEnd, simEnd] = MemoryStream.pair()
  const sim = new SimulatedAutopilot(simEnd)
  const gcs = new MavLinkConnection(gcsEnd)
  void gcs.run()

  return { sim, gcs }
}

it('is read as the pulses of the channels the receiver has, and no more', () => {
  const m = new RcChannels()
  m.chancount = 4
  m.chan1Raw = 1500
  m.chan2Raw = 1100
  m.chan3Raw = 1900
  m.chan4Raw = 65535 // a channel that is not used
  m.chan5Raw = 1234 // past the count: not the receiver's
  m.rssi = 255
  m.timeBootMs = 4200
  const r = rcReadingOf(m)
  expect(r.count).toBe(4)
  expect(r.pulses.join(',')).toBe('1500,1100,1900,0')
  expect(r.rssi).toBe(-1)
  expect(r.timeBootMs).toBe(4200)
})

it('is read up to the last channel with a pulse when RC comes only from overrides (chancount 0)', () => {
  // What an ArduPilot 4.7 with an ExpressLRS receiver in MAVLink mode sent: 16 channels, chancount 0.
  const m = new RcChannels()
  m.chancount = 0
  const pulses = [1500, 1500, 1502, 1500, 988, 1500, 988, 988, 988, 988, 988, 988, 1500, 1500, 1500, 1500]
  pulses.forEach((p, i) => {
    Object.assign(m, { [`chan${i + 1}Raw`]: p })
  })
  m.rssi = 254
  const r = rcReadingOf(m)
  expect(r.count).toBe(16)
  expect(r.pulses.join(',')).toBe('1500,1500,1502,1500,988,1500,988,988,988,988,988,988,1500,1500,1500,1500')
  expect(r.rssi).toBe(254)
})

it('has no channels when chancount is 0 and no channel has a pulse', () => {
  const m = new RcChannels()
  m.chancount = 0
  m.chan3Raw = 65535
  expect(rcReadingOf(m).count).toBe(0)
  expect(rcReadingOf(new RcChannels()).pulses.length).toBe(0)
})

it('keeps an unused channel inside the overridden ones as no pulse', () => {
  const m = new RcChannels()
  m.chan1Raw = 1500
  m.chan2Raw = 65535
  m.chan3Raw = 1200
  const r = rcReadingOf(m)
  expect(r.count).toBe(3)
  expect(r.pulses.join(',')).toBe('1500,0,1200')
})

it('is read with all 18 channels, and a count past 18 is 18', () => {
  const m = new RcChannels()
  m.chancount = 200
  m.chan18Raw = 1777
  m.rssi = 80
  const r = rcReadingOf(m)
  expect(r.count).toBe(18)
  expect(r.pulses[17]).toBe(1777)
  expect(r.rssi).toBe(80)
})

it('comes from the vehicle and is kept as the latest', async () => {
  const { sim, gcs } = connect()
  sim.rcStream = true
  sim.rc = [1500, 1500, 1000, 1500, 2000]
  const monitor = new RcMonitor(gcs, { system: 1, component: 1 })
  sim.start(10)
  await delay(60)
  const first = monitor.latest
  expect(first === null).toBe(false)
  expect(first).toMatchObject({ count: 5, pulses: [1500, 1500, 1000, 1500, 2000], rssi: 100 })
  sim.rc = [1100, 1500, 1000, 1500, 2000]
  await delay(60)
  expect(monitor.latest?.pulses[0]).toBe(1100)
  // after stop it hears no more
  monitor.stop()
  const seen = monitor.count
  await delay(40)
  sim.stop()
  gcs.close()
  expect(monitor.count).toBe(seen)
})

it('does not come from a simulator that is not asked to send it', async () => {
  const { sim, gcs } = connect()
  const monitor = new RcMonitor(gcs, { system: 1, component: 1 })
  sim.start(10)
  await delay(50)
  sim.stop()
  gcs.close()
  expect(monitor.count).toBe(0)
  expect(monitor.latest === null).toBe(true)
})

it('comes when the RC_CHANNELS stream (or every stream) is asked for, and stops when it is stopped', async () => {
  const { sim, gcs } = connect()
  const monitor = new RcMonitor(gcs, { system: 1, component: 1 })
  sim.start(10)
  const ask = (startStop: number): RequestDataStream => Object.assign(new RequestDataStream(), {
    targetSystem: 1, targetComponent: 1, reqStreamId: MavDataStream.RC_CHANNELS, reqMessageRate: 4, startStop,
  })
  await gcs.send(ask(1))
  await delay(50)
  const on = sim.rcStream && monitor.count > 0
  await gcs.send(ask(0))
  await delay(20)
  sim.stop()
  gcs.close()
  monitor.stop()
  expect(`${on} ${sim.rcStream}`).toBe('true false')
})

it('are the least and the greatest pulse of each channel, and how far it moved', () => {
  const x = new RcExtremes()
  x.observe(reading([1500, 1500, 1000]))
  x.observe(reading([1100, 1500, 1000]))
  x.observe(reading([1900, 1490, 2000]))
  x.observe(reading([1500, 0, 1500])) // a channel with no pulse is not a reading
  expect(x.mins.join(',')).toBe('1100,1490,1000')
  expect(x.maxs.join(',')).toBe('1900,1500,2000')
  expect(x.travel(0)).toBe(800)
  expect(x.travel(1)).toBe(10)
  expect(x.travel(2)).toBe(1000)
  expect(x.travel(7)).toBe(0)
  expect(x.travel(-1)).toBe(0)
  expect(x.readings).toBe(4)
  expect(x.glitches).toBe(0)
})

it('keeps a pulse of 1 us or 9000 us out, and counts it', () => {
  const x = new RcExtremes()
  x.observe(reading([1500, 1500]))
  x.observe(reading([1, 9000]))
  x.observe(reading([2201, 799]))
  x.observe(reading([1200, 1800]))
  x.observe(reading([800, 2200])) // the ends of the range are readings
  expect(x.mins.join(',')).toBe('800,1500')
  expect(x.maxs.join(',')).toBe('1500,2200')
  expect(x.glitches).toBe(4)
  expect(x.travel(0)).toBe(700)
})
