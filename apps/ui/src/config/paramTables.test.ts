import { expect, it } from 'vitest'
import { TABLES, portNames, tableRows } from './paramTables'

it('has a row for each port the vehicle has, with the parameters it has', () => {
  const has = new Set(['SERIAL0_BAUD', 'SERIAL0_PROTOCOL', 'SERIAL2_BAUD', 'SERIAL2_PROTOCOL', 'SERIAL2_OPTIONS'])
  expect(tableRows(TABLES.serial, name => has.has(name))).toEqual([
    { n: 0, params: ['SERIAL0_BAUD', 'SERIAL0_PROTOCOL', null] },
    { n: 2, params: ['SERIAL2_BAUD', 'SERIAL2_PROTOCOL', 'SERIAL2_OPTIONS'] },
  ])
})

it('finds the compasses\' parameters by their old names and their new ones', () => {
  const old = new Set(['COMPASS_USE', 'COMPASS_EXTERNAL', 'COMPASS_USE2', 'COMPASS_EXTERN2', 'COMPASS_PRIO1_ID'])
  expect(tableRows(TABLES.compass, name => old.has(name)).map(r => r.params)).toEqual([
    ['COMPASS_USE', 'COMPASS_EXTERNAL', null, 'COMPASS_PRIO1_ID'], ['COMPASS_USE2', 'COMPASS_EXTERN2', null, null],
  ])
  expect(tableRows(TABLES.compass, name => name === 'COMPASS1_ORIENT')[0]?.params[2]).toBe('COMPASS1_ORIENT')
})

it('shows the servos\' pulses live', () => {
  expect(TABLES.servo.live(3)).toBe('servo3')
})

it('knows what a board calls its ports', () => {
  expect(portNames('UARTV1\nSERIAL0 OTG1  TX*=1\nSERIAL3 USART1 TX = 2\nSERIAL4 TX =3\n')).toEqual({ 0: 'OTG1', 3: 'USART1' })
})
