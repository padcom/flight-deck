import type { RehearsalPoint, RehearsalSetup } from '@flight-deck/contract'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { Rehearsal, letBe, programOf } from './rehearsal'
import { rehearsalParams } from './rehearsalParams'
import type { Terrain } from './terrain'

it('takes the simulator of the vehicle\'s kind', () => {
  expect(programOf(join('/sim', 'arducopter'), 'copter')).toBe(join('/sim', 'arducopter'))
  expect(programOf(join('/sim', 'ArduCopter.exe'), 'copter')).toBe(join('/sim', 'ArduCopter.exe'))
  expect(programOf(join('/sim', 'arducopter.exe'), 'quadplane')).toBe(join('/sim', 'arduplane.exe'))
})

it('takes the parameters that say how a mission is flown, and no others', () => {
  const params = ['WPNAV_SPEED', 'FENCE_ALT_MAX', 'FRAME_CLASS', 'ATC_RAT_RLL_P', 'SERIAL1_PROTOCOL', 'FS_GCS_ENABLE']
    .map(name => ({ name, value: 77 }))
  const text = rehearsalParams({ kind: 'copter', params, wind: { from: 90, speed: 4 } })
  expect(text.split('\n').filter(line => line.endsWith(' 77'))).toEqual(['WPNAV_SPEED 77', 'FENCE_ALT_MAX 77'])
  expect(text).toContain('SIM_WIND_SPD 4\nSIM_WIND_DIR 90\n')
  expect(text).toContain('FS_GCS_ENABLE 0\n')
})

it('lets a vehicle be that hovers at the end of its mission, and one that circles at home for longer', () => {
  const at = (wp: number, mode = 'AUTO'): RehearsalPoint => ({ t: 0, lat: 0, lon: 0, alt: 0, sea: 0, wp, mode })
  const state = (groundspeed: number, wpDist: number): Parameters<typeof letBe>[1] => (
    { hud: { groundspeed, climb: 0 }, values: { wpDist } } as unknown as Parameters<typeof letBe>[1]
  )
  expect(letBe(at(3), state(0, 1), 3)).toBe(30)
  expect(letBe(at(2), state(0, 1), 3)).toBe(null)
  expect(letBe(at(3), state(5, 1), 3)).toBe(null)
  expect(letBe(at(2, 'RTL'), state(20, 100), 3)).toBe(120)
  expect(letBe(at(2, 'RTL'), { hud: null, values: {} }, 3)).toBe(null)
})

it('says that there is no simulator', async () => {
  const rehearsal = new Rehearsal('/nowhere', {} as Terrain, () => undefined)
  const setup = { program: 'arducopter', kind: 'copter' } as RehearsalSetup
  expect(await rehearsal.start(setup)).toMatchObject({ reasonKey: 'rehearsal.reason.program' })
  expect(await rehearsal.start({ ...setup, program: '/nowhere/arducopter' })).toMatchObject({ ok: false })
  expect(rehearsal.stop()).toEqual({ ok: true })
})
