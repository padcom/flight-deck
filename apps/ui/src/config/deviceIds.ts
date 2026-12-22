// The device ids ArduPilot keeps in parameters (COMPASS_DEV_ID, INS_ACC_ID, BARO1_DEVID …), decoded: the kind of bus, which bus,
// the address on it, and the sensor. The tables are Mission Planner's (ExtLibs/Utilities/Device.cs). Pure.

/** A device, by its id. */
export interface DeviceId {
  /** The parameter. */
  param: string
  /** The id. */
  id: number
  /** The kind of bus. */
  busType: string
  /** Which bus. */
  bus: number
  /** The address on the bus. */
  address: number
  /** The sensor; its number when it has no name here. */
  device: string
}

/** Names by number. */
type Names = Readonly<Record<number, string>>

/** The kinds of bus. */
const BUSES: Names = { 1: 'I2C', 2: 'SPI', 3: 'DroneCAN', 4: 'SITL', 5: 'MSP', 6: 'Serial' }

/** The kind of bus DroneCAN is. */
const DRONECAN = 3

/** The compasses. */
const COMPASS: Names = {
  0x01: 'HMC5883_OLD', 0x07: 'HMC5883', 0x02: 'LSM303D', 0x04: 'AK8963', 0x05: 'BMM150', 0x06: 'LSM9DS1',
  0x08: 'LIS3MDL', 0x09: 'AK09916', 0x0A: 'IST8310', 0x0B: 'ICM20948', 0x0C: 'MMC3416', 0x0D: 'QMC5883L',
  0x0E: 'MAG3110', 0x0F: 'SITL', 0x10: 'IST8308', 0x11: 'RM3100', 0x12: 'RM3100_2', 0x13: 'MMC5983', 0x14: 'AK09918',
  0x15: 'AK09915', 0x16: 'QMC5883P', 0x17: 'BMM350', 0x18: 'IIS2MDC', 0x19: 'LIS2MDL', 0x1A: 'AF9838', 0x1B: 'AK09940A',
}

/** The accelerometers and gyroscopes. */
const IMU: Names = {
  0x09: 'BMI160', 0x10: 'L3G4200D', 0x11: 'LSM303D', 0x12: 'BMA180', 0x13: 'MPU6000', 0x16: 'MPU9250', 0x17: 'IIS328DQ',
  0x18: 'LSM9DS1', 0x21: 'MPU6000', 0x22: 'L3GD20', 0x24: 'MPU9250', 0x25: 'I3G4250D', 0x26: 'LSM9DS1', 0x27: 'ICM20789',
  0x28: 'ICM20689', 0x29: 'BMI055', 0x2A: 'SITL', 0x2B: 'BMI088', 0x2C: 'ICM20948', 0x2D: 'ICM20648', 0x2E: 'ICM20649',
  0x2F: 'ICM20602', 0x30: 'ICM20601', 0x31: 'ADIS1647X', 0x32: 'SERIAL', 0x33: 'ICM40609', 0x34: 'ICM42688',
  0x35: 'ICM42605', 0x36: 'ICM40605', 0x37: 'IIM42652', 0x38: 'BMI270', 0x39: 'BMI085', 0x3A: 'ICM42670',
  0x3B: 'ICM45686', 0x3C: 'SCHA63T', 0x3D: 'IIM42653', 0x3E: 'LSM6DSV16X', 0x3F: 'ASM330', 0x40: 'ADIS16607',
  0x41: 'ZEROONE_FPGA_SCH16T', 0x42: 'LSM6DSV32X', 0x43: 'LSM6DSK320X', 0x44: 'ICM56686',
}

/** The barometers. */
const BARO: Names = {
  0x01: 'SITL', 0x02: 'BMP085', 0x03: 'BMP280', 0x04: 'BMP388', 0x05: 'DPS280', 0x06: 'DPS310', 0x07: 'FBM320',
  0x08: 'ICM20789', 0x09: 'KELLERLD', 0x0A: 'LPS2XH', 0x0B: 'MS5611', 0x0C: 'SPL06', 0x0D: 'DRONECAN', 0x0E: 'MSP',
  0x0F: 'ICP101XX', 0x10: 'ICP201XX', 0x11: 'MS5607', 0x12: 'MS5837_30BA', 0x13: 'MS5637', 0x14: 'BMP390',
  0x15: 'BMP581', 0x16: 'SPA06', 0x17: 'AUAV', 0x18: 'MS5837_02BA',
}

/** The airspeed sensors. */
const AIRSPEED: Names = {
  0x01: 'SITL', 0x02: 'MS4525', 0x03: 'MS5525', 0x04: 'DLVR', 0x05: 'MSP', 0x06: 'SDP3X', 0x07: 'DRONECAN',
  0x08: 'ANALOG', 0x09: 'NMEA', 0x0A: 'ASP5033', 0x0B: 'AUAV', 0x0C: 'SCRIPTING',
}

/** The sensors of each library, by how its parameters begin. */
const LIBRARIES: readonly (readonly [string, Names])[] = [
  ['COMPASS', COMPASS],
  ['INS', IMU],
  ['BARO', BARO],
  ['ARSPD', AIRSPEED],
]

/** The parameters that are device ids. */
const DEVICE_ID = /^(?:COMPASS.*_DEV_ID\d?|COMPASS_PRIO\d_ID|INS\d?_?(?:ACC|GYR)\d?_ID|BARO\d_DEVID|ARSPD\d?_DEVID)$/u

/**
 * A number's name.
 *
 * @param names the names
 * @param number the number
 * @returns the name, or the number
 */
function nameOf(names: Names, number: number): string {
  return names[number] ?? String(number)
}

/**
 * The sensor of a device id. One on DroneCAN says only which of its node's sensors it is, not what it is.
 *
 * @param names the sensors of its library
 * @param id the id
 * @returns its name
 */
function sensorOf(names: Names, id: number): string {
  const number = id >> 16 & 255

  return (id & 7) === DRONECAN ? `#${number - 1}` : nameOf(names, number)
}

/**
 * Decodes a device id.
 *
 * @param param the parameter it is in
 * @param id the id
 * @returns the device
 */
export function deviceOf(param: string, id: number): DeviceId {
  const names = LIBRARIES.find(([prefix]) => param.startsWith(prefix))?.[1] ?? {}

  return {
    param, id, busType: nameOf(BUSES, id & 7), bus: id >> 3 & 31, address: id >> 8 & 255, device: sensorOf(names, id),
  }
}

/**
 * The devices a vehicle has.
 *
 * @param params its parameters
 * @returns the devices, by parameter (an id of 0 is none)
 */
export function devicesOf(params: Iterable<{ name: string, value: number }>): DeviceId[] {
  return [...params].filter(p => p.value !== 0 && DEVICE_ID.test(p.name))
    .map(p => deviceOf(p.name, p.value))
    .sort((a, b) => a.param.localeCompare(b.param, 'en', { numeric: true }))
}
