// What ArduPilot's reasons for not arming mean, and where each is put right. The reasons are AP_Arming's, the vehicles' and the
// libraries' (ArduPilot 4.4 to 4.8): English texts, so they are known by their words. Pure.

/** Where a reason is put right. */
export interface Remedy {
  /** A page of Setup or Config. */
  page?: string
  /** A command. */
  command?: string
}

/** What a reason means: its message is `flight.arming.why.<id>`. */
export interface Rule extends Remedy {
  /** Its name. */
  id: string
  /** The words it is known by. */
  words: RegExp
}

/** The rules: the first whose words are found is the one. */
export const RULES: readonly Rule[] = [
  // (before those of the compass and the sensors, which may be what it has to restart for)
  { id: 'reboot', words: /requires? reboot|, reboot$|or reboot/iu, command: 'vehicle.reboot' },
  { id: 'accelCalibration', words: /3D Accel calibration needed/iu, page: 'setup.accel-calibration' },
  { id: 'busy', words: /calibration running|RC calibrating|cal running|Downloading logs/iu },
  { id: 'compassField', words: /Check mag field/iu, page: 'setup.compass' },
  { id: 'compassField', words: /Compasses inconsistent/iu, page: 'setup.compass' },
  { id: 'compass', words: /^Compass (?:not calibrated|offsets)/iu, page: 'setup.compass' },
  { id: 'device', words: /^Compass/iu, page: 'setup.compass' },
  { id: 'still', words: /Gyros not calibrated|Gyros inconsistent|Accels inconsistent|temperature cal|heater temp/iu },
  { id: 'sensor', words: /^(?:Accels|Gyros|Baro\b.*) not healthy|IOMCU/iu, command: 'vehicle.reboot' },
  { id: 'altitude', words: /Altitude disparity|alt error/iu, command: 'vehicle.calibrateBaro' },
  { id: 'leaning', words: /^Leaning/iu },
  { id: 'fence', words: /fence/iu, page: 'config.geofence' },
  { id: 'mission', words: /rally/iu, command: 'nav.plan' },
  { id: 'gps', words: /GPS|HDOP|position estimate|waiting for home|^Bad fix|No world position/iu },
  { id: 'estimate', words: /^(?:AHRS|EKF)|AHRS not|Alt Estimate/iu },
  { id: 'throttle', words: /throttle.*(?:too high|not zero|not near)|^Throttle \(RC\d+\)/iu },
  { id: 'radio', words: /RC not found|Radio failsafe|Waiting for RC|below failsafe/iu, page: 'setup.radio-calibration' },
  {
    id: 'radioCalibration',
    words: /radio (?:min|max)|RC\d+_(?:MIN|MAX)|not cent(?:er|re)|not neutral|FS_THR_VALUE|THR_FS_VALUE/iu,
    page: 'setup.radio-calibration',
  },
  { id: 'stopped', words: /Emergency Stop|Interlock|Disarm Switch/iu },
  { id: 'safety', words: /safety switch/iu, command: 'vehicle.safetyOff' },
  { id: 'battery', words: /^Battery/iu, page: 'setup.battery-monitor' },
  { id: 'power', words: /^Board \(|Servo voltage/iu },
  { id: 'card', words: /Logging|SD card/iu },
  { id: 'mode', words: /mode not (?:rudder-)?armable|not Q mode|not in VTOL/iu, command: 'arming.modes' },
  { id: 'mission', words: /mission|DO_LAND|DO_RETURN|takeoff waypoint|VTOL land/iu, command: 'nav.plan' },
  { id: 'frame', words: /frame[ _]class|^Frame:|^Motors: Check frame/iu, page: 'setup.frame-type' },
  { id: 'outputs', words: /SERVO\w*_|motor mask|need a servo output/iu, page: 'setup.servo-output' },
  { id: 'groundStation', words: /GCS failsafe/iu, page: 'setup.failsafe' },
  { id: 'device', words: /rangefinder|rnfnd|rfnd|^RNGFND/iu, page: 'setup.range-finder' },
  { id: 'device', words: /^Airspeed/iu, page: 'setup.airspeed' },
  { id: 'device', words: /DroneCAN|PiccoloCAN/iu, page: 'setup.dronecan' },
  { id: 'fault', words: /Internal error|CrashDump|Main loop slow|System not init|out of memory/iu, command: 'vehicle.reboot' },
]

/**
 * What a reason means.
 *
 * @param text the vehicle's words
 * @returns the rule, or undefined when it is not known
 */
export function ruleOf(text: string): Rule | undefined {
  return RULES.find(({ words }) => words.test(text))
}

/**
 * The names a reason says that may be parameters'.
 *
 * @param text the vehicle's words
 * @returns the names
 */
export function namesIn(text: string): string[] {
  return text.match(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/gu) ?? []
}
