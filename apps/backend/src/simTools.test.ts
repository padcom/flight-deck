// The other aircraft, and ArduPilot in a simulation.
import type { Aircraft, SitlState } from '@flight-deck/contract'
import { AdsbVehicle, MavLinkConnection, MemoryStream } from '@flight-deck/mavlink'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { Sitl, sitlArgs } from './sitl'
import { Traffic } from './traffic'

it('tells the other aircraft until they are not heard any more', async () => {
  const [near, far] = MemoryStream.pair()
  const conn = new MavLinkConnection(near)
  void conn.run()
  const told: Aircraft[][] = []
  let now = 0
  const link = { connection: () => ({ conn, target: { system: 1, component: 1 } }) }
  const traffic = new Traffic({
    link, tell: list => told.push(list), clock: () => now,
    open: () => Promise.reject(new Error('no')), get: () => Promise.reject(new Error('no')),
    wait: () => Promise.resolve(),
  })
  traffic.round()
  const plane = { ICAOAddress: 5, callsign: 'ABC', lat: 525e6, lon: 21e7, altitude: 1e6, heading: 9000, horVelocity: 5000 }
  await new MavLinkConnection(far).send(Object.assign(new AdsbVehicle(), plane))
  await vi.waitFor(() => {
    traffic.round()
    expect(told.at(-1)).toEqual([{
      icao: 5, callsign: 'ABC', lat: 52.5, lon: 21, alt: 1000, heading: 90, speed: 50, climb: 0, squawk: '', threat: 0, own: true,
    }])
  })
  now = 60_000
  traffic.round()
  traffic.round()
  expect(told.filter(list => list.length === 0)).toHaveLength(1)
  near.close()
})

const SETUP = { program: process.execPath, model: 'quad', lat: 1, lon: 2, alt: 3, speedup: 1, defaults: '' }

it('starts a program for the simulation, and tells what it says', async () => {
  expect(sitlArgs({ ...SETUP, defaults: 'a b' })).toEqual(
    ['--model', 'quad', '--home', '1,2,3,0', '--speedup', '1', '-I0', '--defaults', 'a b'],
  )
  const folder = await mkdtemp(join(tmpdir(), 'sitl-'))
  const states: SitlState[] = []
  const sitl = new Sitl(folder, state => states.push(state))
  expect(await sitl.start({ ...SETUP, program: 'relative' })).toMatchObject({ reasonKey: 'sitl.reason.program' })
  expect(await sitl.start({ ...SETUP, program: join(folder, 'none') })).toMatchObject({ reasonKey: 'sitl.reason.failed' })
  expect(await sitl.start(SETUP)).toEqual({ ok: true })
  expect(await sitl.start(SETUP)).toMatchObject({ reasonKey: 'sitl.reason.running' })
  await vi.waitFor(() => expect(states.at(-1)?.running).toBe(false), 5000)
  expect(states.at(-1)!.lines.join()).toContain('bad option')
  await rm(folder, { recursive: true })
})
