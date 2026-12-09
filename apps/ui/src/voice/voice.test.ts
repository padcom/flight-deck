// The spoken messages: which are due, which clip says them, and in what order.
import type { HeartbeatState, VehicleState } from '@flight-deck/contract'
import { flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { unknownVehicle } from '../backend/vehicle'
import { testContext } from '../commands/testing'
import { spokenLanguage } from './languages'
import { METRIC } from '../units'
import { clipFor, clipsOf } from './clips'
import { type Playing, type Speech, createQueue } from './queue'
import { type Look, createLooker } from './sayings'
import { MESSAGES, createVoice, followVoice, heardIn } from './voice'

const LIMITS = { battery: 30, altitude: 0, groundspeed: 0, airspeed: 0, status: 0 }

const beat = (more: Partial<HeartbeatState> = {}): HeartbeatState => (
  { type: 2, autopilot: 3, mode: 5, modeName: 'LOITER', armed: true, systemStatus: 4, at: 0, ...more })

const flying = (more: Partial<VehicleState> = {}): VehicleState => ({ ...unknownVehicle(), heartbeat: beat(), ...more })

const high = (altRel: number): VehicleState['position'] => (
  { lat: 0, lon: 0, altMsl: 0, altRel, vn: 0, ve: 0, vd: 0, heading: null, at: 0 })

const look = (more: Partial<Look> = {}): Look => ({
  now: 0, system: 1, state: flying(), link: { kind: 'connected', target: { kind: 'sim' }, system: 1 }, compass: 'idle',
  homeward: '', limits: LIMITS, units: METRIC, ...more,
})

it('says that the motors are armed and the mode is another, but not of the first look or another vehicle', () => {
  const take = createLooker()
  expect(take(look())).toEqual([])
  const changed = flying({ heartbeat: beat({ armed: false, mode: 6, modeName: 'RTL' }) })
  expect(take(look({ state: changed }))).toEqual([{ id: 'disarmed' }, { id: 'mode', value: 'RTL' }])
  expect(take(look({ system: 2 }))).toEqual([])
})

it('says the waypoint only in a mission that is flown', () => {
  const at = (wpNumber: number, modeName: string): Look => look({
    state: flying({ heartbeat: beat({ modeName }), values: { wpNumber } }),
  })
  const take = createLooker()
  take(at(1, 'AUTO'))
  expect(take(at(2, 'AUTO'))).toEqual([{ id: 'waypoint', value: 2 }])
  expect(take(at(3, 'LOITER'))).toEqual([])
})

it('says that the battery is low every 30 seconds', () => {
  const take = createLooker()
  const at = (seconds: number, remaining: number | null) => take(look({
    now: seconds * 1000, state: flying({ battery: { voltage: 14, current: null, remaining, at: 0 } }),
  }))
  expect([at(0, 30), at(1, 29), at(20, 25), at(31, 24), at(90, null)])
    .toEqual([[], [{ id: 'battery', value: 29 }], [], [{ id: 'battery', value: 24 }], []])
})

it('says that the link is lost, for how long there is no data, and that it is back', () => {
  const take = createLooker()
  take(look())
  const lost = { kind: 'lost', target: { kind: 'sim' }, system: 1, since: 0 } as const
  expect(take(look({ now: 3000, link: lost }))).toEqual([{ id: 'connectionLost' }])
  expect(take(look({ now: 6000, link: lost }))).toEqual([{ id: 'noData', value: 5 }])
  expect(take(look({ now: 8000, link: lost }))).toEqual([])
  expect(take(look({ now: 11_000, link: lost }))).toEqual([{ id: 'noData', value: 10 }])
  expect(take(look({ now: 12_000 }))).toEqual([{ id: 'connectionBack' }])
})

it('says that the height and the speed are low, and what they are, in the units chosen', () => {
  const take = createLooker()
  const hud = { airspeed: 4, groundspeed: 4, heading: 0, throttle: 0, climb: 0, at: 0 }
  const units = { length: 'ft', height: 'ft', speed: 'km/h' } as const
  take(look({ state: flying({ position: high(20) }) }))
  expect(take(look({
    now: 1000, units, limits: { ...LIMITS, altitude: 10, airspeed: 5, status: 30 }, state: flying({ hud, position: high(3.048) }),
  }))).toEqual([
    { id: 'lowAltitude' },
    { id: 'altitudeFeet', value: expect.closeTo(10) },
    { id: 'lowAirspeed' },
    { id: 'altitudeFeet', value: expect.closeTo(10) },
    { id: 'speedKilometres', value: expect.closeTo(14.4) },
  ])
})

it('finds the clip that says a value: the nearest number, the name, or the words for any other', () => {
  const clip = (id: string, value: string | number = '') => clipFor(id, MESSAGES[id]!, value)
  expect([clip('armed'), clip('battery', 24), clip('altitudeMetres', 47), clip('altitudeMetres', -2), clip('mode', 'RTL')])
    .toEqual(['armed', 'battery.24', 'altitudeMetres.45', 'altitudeMetres.0', 'mode.RTL'])
  expect([clip('mode', 'MODE 99'), clip('waypoint', 400), clip('altitudeMetres', 4000), clip('mode', 'toString')])
    .toEqual(['mode.other', 'waypoint.other', null, 'mode.other'])
  expect(clipsOf('mode', MESSAGES.mode!)).toContainEqual({ name: 'mode.RTL', words: 'Return to launch mode.' })
})

it('knows what the vehicle says', () => {
  expect(heardIn('Potential Thrust Loss (3)')).toEqual({ id: 'thrustLoss', value: '3' })
  expect(heardIn('Radio Failsafe - Disarming')?.id).toBe('radioFailsafe')
  expect(heardIn('Radio Failsafe Cleared')?.id).toBe('radioFailsafeOver')
  expect(heardIn('EKF Failsafe: changed to LAND Mode')?.id).toBe('ekfFailsafe')
  expect(heardIn('CrashDump data detected')).toBeUndefined()
})

it('says a refusal to arm in its own language (in the flight mode, those it knows, any other), not why it is not ready', () => {
  const idOf = (text: string): string => heardIn(text)!.id

  expect(idOf('Arm: RTL mode not armable')).toBe('modeNotArmable')
  expect(idOf('Arm: Throttle too high')).toBe('throttleNotZero')
  expect(idOf('Arm: Motor Emergency Stopped')).toBe('motorsStopped')
  expect(idOf('Arm: Safety switch on')).toBe('armRefused')
  expect(heardIn('PreArm: RC not found')).toBeUndefined()
})

it('says the urgent first, cutting the rest short, and only the newest of a name', async () => {
  const said: string[] = []
  const ends: (() => void)[] = []
  const queue = createQueue(({ words }): Playing => {
    said.push(words)

    let end = (): void => { /* not yet */ }
    const done = new Promise<void>(resolve => {
      end = resolve
    })
    ends.push(end)

    return { done, stop: end }
  })
  const speech = (id: string, words: string, urgent = false): Speech => ({ id, words, urgent, clip: id, language: 'en' })
  queue.say(speech('a', 'one'))
  queue.say(speech('b', 'old'))
  queue.say(speech('b', 'new'))
  queue.say(speech('c', 'warning', true))
  queue.say(speech('d', 'second warning', true))
  expect(said).toEqual(['one', 'warning'])
  ends[1]!()
  await flushPromises()
  ends[2]!()
  await flushPromises()
  expect(said).toEqual(['one', 'warning', 'second warning', 'new'])
})

/**
 * The voice over a context.
 *
 * @returns the context, what was said, and what stops it
 */
function speaking() {
  const [ctx, said] = [testContext(), [] as (string | null)[]]
  const scope = effectScope()
  scope.run(() => {
    const queue = {
      say: ({ clip, words, language }: Speech) => void said.push(`${language}/${clip ?? `(${words})`}`.replace('en/', '')),
      hush: vi.fn(),
    }
    const armed = (): boolean => ctx.vehicle.state.value.heartbeat?.armed === true
    const voice = createVoice(ctx.preferences.settings, armed, ctx.preferences.spoken, queue)
    followVoice(ctx, ref(''), voice)
  })
  ctx.vehicle.selected.value = 1
  ctx.vehicle.state.value = flying()

  return { ctx, said, stop: () => scope.stop() }
}

it('speaks unless it is turned off, and what the settings have on', async () => {
  const { ctx, said, stop } = speaking()
  const { settings } = ctx.preferences
  const arm = async (armed: boolean): Promise<void> => {
    ctx.vehicle.state.value = flying({ heartbeat: beat({ armed }) })
    await flushPromises()
  }
  await flushPromises()
  await arm(false)
  expect(said).toEqual(['disarmed'])
  settings.voice.value = false
  await arm(true)
  await arm(false)
  expect(said).toEqual(['disarmed'])
  settings.voice.value = true
  await arm(true)
  settings.voiceArming.value = false
  await arm(false)
  stop()
  expect(said.toSorted()).toEqual(['armed', 'disarmed', 'voiceOn'])
})

it("says the vehicle's warnings, reads out those that aren't recorded, and leaves out why it doesn't arm", async () => {
  const { ctx, said, stop } = speaking()
  await flushPromises()
  const at = Date.now() + 1
  ctx.vehicle.messages.value = [
    { system: 1, at: 1, severity: 0, text: 'Crash: old' },
    { system: 1, at, severity: 2, text: 'EKF variance' },
    { system: 1, at, severity: 4, text: 'Something new' },
    { system: 1, at, severity: 6, text: 'Something dull' },
    { system: 1, at, severity: 2, text: 'PreArm: Throttle too high' },
  ]
  ctx.vehicle.state.value = flying({ values: { fenceBreached: 1 } })
  await flushPromises()
  stop()
  expect(said.toSorted()).toEqual(['(Something new)', 'ekfVariance', 'fenceBreached'])
})

it('speaks the language of the app when there are recordings in it, else English, unless another is chosen', () => {
  const spoken = (chosen: string, app: string, ...computer: string[]): string => spokenLanguage(chosen, app, computer)
  expect([spoken('', 'de', 'en-GB'), spoken('', 'fr', 'fr-FR'), spoken('pl', 'fr'), spoken('en', 'en', 'en-GB')])
    .toEqual(['de', 'en', 'pl', 'en'])
  expect([spoken('', 'en', 'en-GB', 'en-US'), spoken('', 'en', 'pl', 'en-US'), spoken('', 'fr', 'fr', 'en-AU')])
    .toEqual(['en-GB', 'en', 'en-GB'])
})

it("says so in the new language when it is another, and the vehicle's own words in English", async () => {
  const { ctx, said, stop } = speaking()
  await flushPromises()
  ctx.preferences.settings.voiceLanguage.value = 'pl'
  await flushPromises()
  ctx.vehicle.messages.value = [{ system: 1, at: Date.now() + 1, severity: 4, text: 'Something new' }]
  await flushPromises()
  stop()
  expect(said).toEqual(['pl/voiceOn', '(Something new)'])
})
