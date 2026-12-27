// What logs show of the rangefinders.
import { DfEncoder } from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { findings, readDataFlash } from './index'

/** A reading: when (s), its state, and its distance (m). */
type Reading = [time: number, state: number, distance: number]

/**
 * The log of a multicopter with a rangefinder, armed from 10 s to 20 s.
 *
 * @param readings what it read
 * @param params its parameters
 * @param arms how arming is logged
 * @returns what is found of rangefinders
 */
async function found(
  readings: readonly Reading[], params: Record<string, number>, arms: 'ARM' | 'POWR' | null = 'ARM',
): Promise<Record<string, unknown>> {
  const e = new DfEncoder()
  e.define(1, 'ARM', 'QB', 'TimeUS,ArmState')
  e.define(2, 'POWR', 'QH', 'TimeUS,Safety')
  e.define(3, 'PARM', 'QNf', 'TimeUS,Name,Value')
  e.define(4, 'RFND', 'QBfBB', 'TimeUS,Instance,Dist,Stat,Orient')
  e.define(5, 'CTUN', 'Qf', 'TimeUS,ThO')
  Object.entries(params).forEach(([name, value]) => e.add(3, [1, 0, value], ['', name, '']))
  e.add(5, [1, 0], [])
  const armings: Record<string, [number, number][]> = { ARM: [[10, 1], [20, 0]], POWR: [[1, 1], [10, 5], [20, 1]] }
  armings[arms ?? '']?.forEach(([time, state]) => e.add(arms === 'ARM' ? 1 : 2, [time * 1e6, state], []))
  readings.forEach(([time, state, distance]) => e.add(4, [time * 1e6, 0, distance, state, 25], []))
  const all = findings(await readDataFlash(e.bytes(), () => Promise.resolve()))

  return Object.fromEntries(all.filter(({ id }) => id.startsWith('rangefinder'))
    .map(({ id, standing, value }) => [id, [standing, value]]))
}

/** On the ground before arming, then three readings with none (two in the air, one after the landing). */
const LOST: Reading[] = [[5, 4, 0.3], [6, 4, 0.3], [11, 1, 0], [12, 0, 0], [13, 4, 2], [21, 1, 0]]

it('finds a rangefinder that gave no reading while armed, and one that reads wrong on the ground', async () => {
  const wrong = { rangefinderMissing: ['good', 0], rangefinderSilent: ['warning', 2], rangefinderGround: ['warning', 0.2] }
  expect(await found(LOST, { RNGFND1_TYPE: 10, RNGFND1_GNDCLR: 0.1 })).toEqual(wrong)
  expect(await found(LOST, { RNGFND1_TYPE: 10, RNGFND1_GNDCLEAR: 10 }, 'POWR')).toEqual(wrong)
})

it('allows 10 cm on the ground, and a radar that has no data', async () => {
  const good = { rangefinderMissing: ['good', 0], rangefinderSilent: ['warning', 1], rangefinderGround: ['good', 0.1] }
  expect(await found(LOST, { RNGFND1_TYPE: 39, RNGFND1_GNDCLR: 0.2 })).toEqual(good)
})

it('does not judge by the arming when the log does not say it', async () => {
  expect(await found(LOST, { RNGFND1_TYPE: 10, RNGFND1_GNDCLR: 0.1 }, null)).toEqual({ rangefinderMissing: ['good', 0] })
})

it('finds rangefinders that were set up and not found', async () => {
  expect(await found([], { RNGFND1_TYPE: 10, RNGFND2_TYPE: 0 })).toEqual({ rangefinderMissing: ['warning', 1] })
  expect(await found(LOST, { RNGFND1_TYPE: 10, RNGFNDA_TYPE: 10 })).toMatchObject({ rangefinderMissing: ['warning', 1] })
  expect(await found([], { RNGFND1_TYPE: 0 })).toEqual({})
})
