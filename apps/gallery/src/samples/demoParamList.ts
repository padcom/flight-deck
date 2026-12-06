// Made-up parameters for the parameter list sample (some forty, in a dozen groups), with metadata in the shape
// @flight-deck/param-metadata reads from ArduPilot's files: the words stand in for a downloaded apm.pdef.xml (data, not the
// gallery's own text). Also the firmware's defaults, and a parameter file to load and to compare with.
import type { Metadata, ParamEntry, ParamMeta } from '@flight-deck/param-metadata'

/** One parameter: name, type, the vehicle's value, the firmware's default, and the metadata. */
type Row = [name: string, type: string, value: number, fallback: number, meta: ParamMeta]

const ON_OFF = { 0: 'Disabled', 1: 'Enabled' }
const STD = 'standard' as const
const ADV = 'advanced' as const

const ROWS: Row[] = [
  ['ARMING_CHECK', 'INT32', 1, 1, {
    description: 'Arming checks', user: STD,
    bits: { 0: 'All', 1: 'Barometer', 2: 'Compass', 3: 'GPS lock', 4: 'INS', 5: 'Parameters', 6: 'RC channels' },
  }],
  ['ARMING_RUDDER', 'INT8', 2, 2, {
    description: 'Arm with the rudder', user: ADV,
    values: { 0: 'Disabled', 1: 'Arm only', 2: 'Arm and disarm' },
  }],
  ['ARMING_ACCTHRESH', 'REAL32', 0.75, 0.75, {
    description: 'Accelerometer error threshold', units: 'm/s/s', min: 0.25, max: 3,
    user: ADV,
  }],
  ['BATT_MONITOR', 'INT8', 4, 0, {
    description: 'Battery monitoring', user: STD, rebootRequired: true,
    values: { 0: 'Disabled', 3: 'Analog voltage only', 4: 'Analog voltage and current' },
  }],
  ['BATT_CAPACITY', 'INT32', 5200, 3300, {
    description: 'Battery capacity', units: 'mAh', min: 0, user: STD,
    longDescription: 'Capacity of the battery in mAh when full.',
  }],
  ['BATT_LOW_VOLT', 'REAL32', 14.2, 10.5, {
    description: 'Low battery voltage', units: 'V', user: STD,
    longDescription: 'Battery voltage that triggers a low battery failsafe. Set to 0 to disable.',
  }],
  ['BATT_CRT_VOLT', 'REAL32', 13.6, 0, { description: 'Critical battery voltage', units: 'V', user: STD }],
  ['BATT_FS_LOW_ACT', 'INT8', 2, 0, {
    description: 'Low battery failsafe action', user: STD,
    values: { 0: 'None', 1: 'Land', 2: 'Return', 3: 'SmartRTL' },
  }],
  ['COMPASS_USE', 'INT8', 1, 1, { description: 'Use the first compass for yaw', values: ON_OFF, user: ADV }],
  ['COMPASS_OFS_X', 'REAL32', 23.5, 0, {
    description: 'Compass offsets in milligauss on the X axis', units: 'mGauss',
    min: -400, max: 400, user: ADV,
  }],
  ['COMPASS_OFS_Y', 'REAL32', -11.25, 0, {
    description: 'Compass offsets in milligauss on the Y axis', units: 'mGauss',
    min: -400, max: 400, user: ADV,
  }],
  ['COMPASS_OFS_Z', 'REAL32', 48, 0, {
    description: 'Compass offsets in milligauss on the Z axis', units: 'mGauss',
    min: -400, max: 400, user: ADV,
  }],
  ['FENCE_ENABLE', 'INT8', 1, 0, { description: 'Fence enable', values: ON_OFF, user: STD }],
  ['FENCE_TYPE', 'INT8', 3, 7, {
    description: 'Fence type', user: STD,
    bits: { 0: 'Max altitude', 1: 'Circle', 2: 'Polygon', 3: 'Min altitude' },
  }],
  ['FENCE_ALT_MAX', 'REAL32', 120, 100, { description: 'Fence maximum altitude', units: 'm', min: 10, max: 1000, user: STD }],
  ['FENCE_RADIUS', 'REAL32', 300, 300, { description: 'Circular fence radius', units: 'm', min: 30, max: 10000, user: STD }],
  ['FENCE_ACTION', 'INT8', 1, 1, {
    description: 'Fence action', user: STD,
    values: { 0: 'Report only', 1: 'Return or land', 2: 'Always land' },
  }],
  ['FS_THR_ENABLE', 'INT8', 1, 1, {
    description: 'Throttle failsafe', user: STD,
    values: { 0: 'Disabled', 1: 'Return', 2: 'Continue mission', 3: 'Land' },
  }],
  ['FS_THR_VALUE', 'INT16', 975, 975, { description: 'Throttle failsafe value', units: 'PWM', min: 910, max: 1100, user: STD }],
  ['FS_GCS_ENABLE', 'INT8', 0, 0, {
    description: 'Ground station failsafe', user: STD,
    values: { 0: 'Disabled', 1: 'Return', 2: 'Continue mission', 5: 'Land' },
  }],
  ['FS_EKF_THRESH', 'REAL32', 0.8, 0.8, { description: 'EKF failsafe variance threshold', min: 0.6, max: 1, user: ADV }],
  ['GPS_TYPE', 'INT8', 1, 1, {
    description: 'GPS type', user: ADV, rebootRequired: true,
    values: { 0: 'None', 1: 'Auto', 2: 'uBlox', 5: 'NMEA' },
  }],
  ['GPS_AUTO_SWITCH', 'INT8', 1, 1, {
    description: 'Automatic switchover to GPS reporting best lock', values: ON_OFF,
    user: ADV,
  }],
  ['GPS_GNSS_MODE', 'INT8', 0, 0, {
    description: 'GNSS system configuration', user: ADV,
    bits: { 0: 'GPS', 1: 'SBAS', 2: 'Galileo', 3: 'Beidou', 6: 'GLONASS' },
  }],
  ['LAND_SPEED', 'INT16', 50, 50, { description: 'Land speed', units: 'cm/s', min: 30, max: 200, increment: 10, user: STD }],
  ['LAND_ALT_LOW', 'INT16', 1000, 1000, { description: 'Land alt low', units: 'cm', min: 100, max: 10000, user: ADV }],
  ['LOG_BITMASK', 'INT32', 176126, 176126, {
    description: 'Log bitmask', user: STD,
    bits: { 0: 'Fast attitude', 1: 'Medium attitude', 2: 'GPS', 3: 'System performance', 4: 'Control tuning' },
  }],
  ['LOG_DISARMED', 'INT8', 0, 0, { description: 'Enable logging while disarmed', values: ON_OFF, user: ADV }],
  ['PILOT_SPEED_UP', 'INT16', 250, 250, {
    description: 'Pilot maximum vertical speed ascending', units: 'cm/s', min: 50,
    max: 500, user: STD,
  }],
  ['PILOT_THR_FILT', 'REAL32', 0, 0, { description: 'Throttle filter cutoff', units: 'Hz', min: 0, max: 10, user: ADV }],
  ['RC_SPEED', 'INT16', 490, 490, { description: 'ESC update speed', units: 'Hz', min: 50, max: 490, user: ADV }],
  ['RTL_ALT', 'INT32', 1500, 1500, {
    description: 'Return altitude', units: 'cm', min: 200, max: 300000, increment: 100,
    user: STD, longDescription: 'The minimum altitude the vehicle climbs to before returning home. Set to 0 to return at the '
      + 'current altitude.',
  }],
  ['RTL_ALT_FINAL', 'INT32', 0, 0, { description: 'Final return altitude', units: 'cm', min: 0, max: 1000, user: STD }],
  ['RTL_LOIT_TIME', 'INT32', 5000, 5000, {
    description: 'Loiter time before landing', units: 'ms', min: 0, max: 60000,
    user: STD,
  }],
  ['RTL_SPEED', 'INT16', 0, 0, { description: 'Return speed', units: 'cm/s', min: 0, max: 2000, user: STD }],
  ['SERIAL1_BAUD', 'INT32', 57, 57, {
    description: 'Telemetry 1 baud rate', user: STD,
    values: { 9: '9600', 19: '19200', 38: '38400', 57: '57600', 115: '115200' },
  }],
  ['SERIAL1_PROTOCOL', 'INT8', 2, 2, {
    description: 'Telemetry 1 protocol', user: STD, rebootRequired: true,
    values: { 1: 'MAVLink 1', 2: 'MAVLink 2', 5: 'GPS' },
  }],
  ['STAT_BOOTCNT', 'INT16', 214, 0, { description: 'Boot count', readOnly: true, user: STD }],
  ['STAT_FLTTIME', 'INT32', 361_200, 0, { description: 'Total flight time', units: 's', readOnly: true, user: STD }],
  ['STAT_RUNTIME', 'INT32', 512_400, 0, { description: 'Total run time', units: 's', readOnly: true, user: STD }],
  ['SYSID_THISMAV', 'INT16', 1, 1, { description: 'MAVLink system ID of this vehicle', min: 1, max: 255, user: ADV }],
  ['WPNAV_SPEED', 'REAL32', 1000, 1000, {
    description: 'Waypoint horizontal speed target', units: 'cm/s', min: 20,
    max: 2000, increment: 50, user: STD,
  }],
  ['WPNAV_RADIUS', 'REAL32', 200, 200, { description: 'Waypoint radius', units: 'cm', min: 5, max: 1000, user: STD }],
]

/** The vehicle's parameters, as the app gives them to the list (its order: by name). */
export const DEMO_LIST: ParamEntry[] = ROWS.map(([name, type, value]) => ({ name, type, value }))

/** What the metadata says of them. */
export const DEMO_METADATA: Metadata = new Map(ROWS.map(([name, , , , meta]) => [name, meta]))

/** The firmware's defaults (for "Modified from default" and the comparison with the defaults). */
export const DEMO_DEFAULTS: ReadonlyMap<string, number> = new Map(ROWS.map(([name, , , fallback]) => [name, fallback]))

/** The vehicle the parameters are of. */
export const DEMO_VEHICLE = { sysid: 1, compid: 1, type: 'QUADROTOR', autopilot: 'ARDUPILOTMEGA' }

/**
 * A parameter file, as if the person chose one to load or to compare: some values differ, one is out of its usual range, one is
 * not on the vehicle, one is read-only, and one line is not a parameter.
 */
export const DEMO_FILE = [
  '# A parameter file saved from another quadcopter',
  'BATT_CAPACITY,4000',
  'BATT_LOW_VOLT,14.4',
  'FENCE_ALT_MAX,80',
  'FENCE_RADIUS,300',
  'RTL_ALT,500000',
  'WPNAV_SPEED,1200',
  'STAT_BOOTCNT,0',
  'OA_TYPE,1',
  'this line is not a parameter',
  '',
].join('\n')
