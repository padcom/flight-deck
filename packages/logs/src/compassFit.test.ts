// Compasses' calibrations from flights.
import { DfEncoder } from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { compassFits } from './compassFit'
import { type Log, readDataFlash } from './index'

/** Turns: yaw and how far up (radians). */
type Turns = [yaw: number, up: number][]

/**
 * A log of a compass whose calibration is wrong: what it measures is the field over 1.1 on x, with an offset.
 *
 * @param turns how the vehicle was turned
 * @param scale the x scale that is wrong
 * @returns the log
 */
function flight(turns: Turns, scale: number): Promise<Log> {
  const e = new DfEncoder()
  e.define(1, 'MAG', 'Qfffhhhhhh', 'TimeUS,MagX,MagY,MagZ,OfsX,OfsY,OfsZ,MOX,MOY,MOZ')
  turns.forEach(([yaw, up], i) => {
    const field = [Math.cos(yaw) * Math.cos(up) / scale, Math.sin(yaw) * Math.cos(up), Math.sin(up)].map(value => value * 0.5)
    e.add(1, [i, field[0]! - 0.1, field[1]! + 0.05, field[2]!, 0, 0, 0, 0, 0, 0], [])
  })

  return readDataFlash(e.bytes(), () => Promise.resolve())
}

const NOW = new Map([...'XYZ'].flatMap(axis => [[`COMPASS_OFS_${axis}`, 10], [`COMPASS_DIA_${axis}`, 1]] as [string, number][]))

it('works out the offsets of a compass that was turned around', async () => {
  const log = await flight(Array.from({ length: 200 }, (_, i) => [i / 10, 1]), 1)
  const [fit] = compassFits(log, NOW, 0.5)
  const values = Object.fromEntries(fit!.params.map(({ name, value }) => [name, value]))
  expect(values.COMPASS_OFS_X).toBeCloseTo(110, 0)
  expect(values.COMPASS_OFS_Y).toBeCloseTo(-40, 0)
  expect(fit!.after).toBeLessThan(fit!.before / 20)
  expect(values).not.toHaveProperty('COMPASS_DIA_X')
})

it('works out the scales too of one that was turned every way, and nothing of one that was not turned', async () => {
  const log = await flight(Array.from({ length: 600 }, (_, i) => [i / 10, Math.asin(2 * i / 600 - 1)]), 1.1)
  const [fit] = compassFits(log, NOW, 0.5)
  const values = Object.fromEntries(fit!.params.map(({ name, value }) => [name, value]))
  expect(values.COMPASS_DIA_X).toBeCloseTo(1.1, 1)
  expect(values.COMPASS_OFS_X).toBeCloseTo(110, 0)
  const still = await flight(Array.from({ length: 50 }, () => [1, 1]), 1)
  expect(compassFits(still, NOW, 0.5)).toEqual([])
  expect(compassFits(still, NOW, Number.NaN)).toEqual([])
})
