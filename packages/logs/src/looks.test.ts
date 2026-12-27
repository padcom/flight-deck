// What whole logs show.
import { DfEncoder } from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { findings, readDataFlash } from './index'

/**
 * The log of a flight that went wrong in every way.
 *
 * @returns its bytes
 */
function flight(): Uint8Array {
  const e = new DfEncoder()
  e.define(1, 'ARM', 'QB', 'TimeUS,ArmState')
  e.define(2, 'POS', 'Qf', 'TimeUS,RelHomeAlt')
  e.define(3, 'ATT', 'Qff', 'TimeUS,Roll,Pitch')
  e.define(4, 'RCOU', 'QHHHH', 'TimeUS,C1,C2,C3,C4')
  e.define(5, 'PARM', 'QNf', 'TimeUS,Name,Value')
  e.define(6, 'PM', 'QHH', 'TimeUS,NLon,NL')
  e.define(7, 'CTUN', 'Qf', 'TimeUS,ThO')

  for (const [i, name] of ['SERVO1_FUNCTION', 'SERVO2_FUNCTION', 'SERVO3_FUNCTION', 'SERVO4_FUNCTION'].entries()) {
    e.add(5, [1, 0, 33 + i], ['', name, ''])
  }
  e.add(5, [1, 0, 3000], ['', 'ANGLE_MAX', ''])
  e.add(1, [1, 1], [])

  for (let i = 0; i < 20; i++) {
    e.add(2, [i, 50], [])
    e.add(3, [i, i === 10 ? Number.NaN : 75, 0], [])
    e.add(4, [i, 1500, 1500, 1600, 1500], [])
    e.add(6, [i, i * 5, 400], [])
    e.add(7, [i, 1], [])
  }

  return e.bytes()
}

it('finds what is wrong with a whole flight', async () => {
  const found = findings(await readDataFlash(flight(), () => Promise.resolve()))
  expect(Object.fromEntries(found.map(({ id, standing, value }) => [id, [standing, value]]))).toEqual({
    ended: ['bad', 50], notNumbers: ['bad', 1], lean: ['bad', 45], motors: ['warning', 100], loops: ['warning', 23.75],
    thrust: ['bad', 100],
  })
})

/**
 * The log of a board whose voltages sag while it is armed, and once more after it is disarmed.
 *
 * @param vcc the board's voltage while armed (0: not measured)
 * @returns its bytes
 */
function sagging(vcc: number): Uint8Array {
  const e = new DfEncoder()
  e.define(1, 'ARM', 'QB', 'TimeUS,ArmState')
  e.define(2, 'POWR', 'Qff', 'TimeUS,Vcc,VServo')
  e.define(3, 'PARM', 'QNf', 'TimeUS,Name,Value')
  e.add(3, [0, 0, 4.3], ['', 'BRD_VBUS_MIN', ''])
  e.add(3, [0, 0, 4.5], ['', 'BRD_VSERVO_MIN', ''])
  e.add(2, [1, 4.0, 4.0], [])
  e.add(1, [2, 1], [])
  e.add(2, [3, vcc, 5.0], [])
  e.add(2, [4, vcc === 0 ? 0 : 5.0, 4.6], [])
  e.add(1, [5, 0], [])
  e.add(2, [6, 3.9, 3.9], [])

  return e.bytes()
}

// Methodic Configurator 5fc178dd.
it('finds a board voltage that fell to the least ArduPilot arms with, only while armed', async () => {
  const found = findings(await readDataFlash(sagging(4.4), () => Promise.resolve()))
  const of = (id: string): unknown => found.filter(one => one.id === id).map(({ standing, value }) => [standing, value])
  expect([of('boardVoltage'), of('servoVoltage')]).toEqual([
    [['warning', expect.closeTo(4.4)]], [['warning', expect.closeTo(4.6)]],
  ])
  const unmeasured = findings(await readDataFlash(sagging(0), () => Promise.resolve()))
  expect(unmeasured.filter(one => one.id === 'boardVoltage')).toEqual([])
})
