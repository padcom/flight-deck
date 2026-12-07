// Going on with a mission, the radius of a loiter, and the track.
import type { MissionReadOutcome } from '@flight-deck/contract'
import { expect, it, vi } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

const item = (command: number) => ({
  command, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, x: 1, y: 2, z: 3, autocontinue: true,
})

/**
 * A vehicle with a mission of a take off and three waypoints.
 *
 * @param armed whether it is armed
 * @returns the context, the registry and what was asked
 */
function flying(armed: boolean) {
  const ctx = testContext()
  connectTo(ctx, heard(armed, 6))
  const items = [22, 16, 16, 16].map(item)
  ctx.mission.read = () => Promise.resolve<MissionReadOutcome>({ ok: true, items })

  return { ctx, ...testRegistry(ctx) }
}

it('writes the rest of the mission, and flies it when armed', async () => {
  const { ctx, registry, asked } = flying(true)
  await registry.invoke('mission.resume', { seq: 3 })
  expect(asked).toMatchObject([{ hold: true }])
  expect(ctx.calls.map(call => call.name)).toEqual(['missionWrite', 'act', 'setMode'])
  expect((ctx.calls[0]!.param as unknown[]).length).toBe(3)
  expect(ctx.calls[2]!.param).toBe(3)
})

it('arms nothing by itself, and goes on from no waypoint there is not', async () => {
  const { ctx, registry } = flying(false)
  await registry.invoke('mission.resume', { seq: 5 })
  expect(ctx.calls).toEqual([])
  expect(ctx.pushed.at(-1)!.text).toBe('mission.reason.resume')
  await registry.invoke('mission.resume', { seq: 2 })
  expect(ctx.calls.map(call => call.name)).toEqual(['missionWrite', 'act'])
})

it('sets the radius of a loiter, when the vehicle has one, and clears the track', async () => {
  const { ctx, registry } = flying(true)
  expect(registry.availability('vehicle.loiterRadius', { radius: 80 })).toMatchObject({ reasonKey: 'flight.reason.noRadius' })
  ctx.params.has = name => name === 'WP_LOITER_RAD'
  ctx.params.draft = vi.fn()
  await registry.invoke('vehicle.loiterRadius', { radius: -80 })
  expect(ctx.params.draft).toHaveBeenCalledWith('WP_LOITER_RAD', -80)
  await registry.invoke('map.clearTrack')
  expect(ctx.cleared.value).toBe(1)
})
