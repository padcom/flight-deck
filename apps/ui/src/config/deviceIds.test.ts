import { expect, it } from 'vitest'
import { deviceOf, devicesOf } from './deviceIds'

it('decodes a device id: bus, address and sensor', () => {
  // An IST8310 (0x0A) at 0x0E on the second I2C bus.
  expect(deviceOf('COMPASS_DEV_ID', 0x0A0E09)).toEqual({
    param: 'COMPASS_DEV_ID', id: 0x0A0E09, busType: 'I2C', bus: 1, address: 14, device: 'IST8310',
  })
  // A compass of a DroneCAN node: its number there, not a chip.
  expect(deviceOf('COMPASS_DEV_ID', 97_539)).toMatchObject({ busType: 'DroneCAN', address: 125, device: '#0' })
  // The same number is another sensor in another library.
  expect(deviceOf('INS_ACC_ID', 0x2D000A).device).toBe('ICM20648')
  expect(deviceOf('BARO1_DEVID', 0xFF0007)).toMatchObject({ device: '255', busType: '7' })
})

it('finds the vehicle\'s device ids, leaving out the empty ones and what is no device', () => {
  const names = 'INS_ACC2_ID COMPASS_DEV_ID COMPASS_DEV_ID2 BARO1_DEVID SYSID_THISMAV COMPASS1_DEV_ID INS4_ACC_ID'.split(' ')
  const params = names.map(name => ({ name, value: name === 'COMPASS_DEV_ID2' ? 0 : 9 }))
  expect(devicesOf(params).map(d => d.param)).toEqual([
    'BARO1_DEVID', 'COMPASS_DEV_ID', 'COMPASS1_DEV_ID', 'INS_ACC2_ID', 'INS4_ACC_ID',
  ])
})

it('names the sensors ArduPilot added lately (Mission Planner a2654e2c2)', () => {
  expect(deviceOf('INS_ACC_ID', 0x40000A).device).toBe('ADIS16607')
  expect(deviceOf('COMPASS_DEV_ID', 0x1B0E09).device).toBe('AK09940A')
  expect(deviceOf('COMPASS_DEV_ID', 0x130E09).device).toBe('MMC5983')
  expect(deviceOf('ARSPD_DEVID', 0x0C0000).device).toBe('SCRIPTING')
})
