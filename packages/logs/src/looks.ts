// What a whole log shows that deserves a look, more than its fields by themselves: whether it ends in the air, numbers that are
// none, motors that work more than others, accelerometers that disagree, slow loops, too much lean and too little thrust.
import { paramsOf, typeOf } from './story'
import { type Log, columnOf } from './table'

/** What is found: the number, and where it is too great and much too great. */
export interface Found { /**
                          *
                          */
  value: number /**
                 *
                 */
  warning: number /**
                   *
                   */
  bad: number
  /** Whether a lower number is worse (a voltage), not a greater one. */
  lower?: boolean
}

/** The first of the functions of outputs that are motors 1 to 8, and 9 to 12. */
const [MOTOR1, MOTOR9] = [33, 82]

/** The MAV_TYPE multirotors' logs are read as. */
const COPTER = 2

/** How high (m) a log must end for it to have ended in the air. */
const IN_AIR = 3

/** The throttle (0 to 1) at which a vehicle flies. */
const FLYING = 0.15

/**
 * The values of a column.
 *
 * @param log the log
 * @param table its table
 * @param name its name
 * @returns the values; none when it isn't there
 */
function valuesOf(log: Log, table: string, name: string): Float64Array {
  return columnOf(log, table, name)?.column.values ?? new Float64Array(0)
}

/**
 * The middle of values.
 *
 * @param values the values
 * @returns the mean
 */
const meanOf = (values: Float64Array): number => values.reduce((sum, value) => sum + value, 0) / values.length

/**
 * How high a log ends, when the vehicle was still armed.
 *
 * @param log the log
 * @returns metres
 */
function ended(log: Log): Found | null {
  const armed = valuesOf(log, 'ARM', 'ArmState').at(-1)
  const height = valuesOf(log, 'POS', 'RelHomeAlt').at(-1)

  if (armed === undefined || height === undefined) {
    return null
  }

  return { value: armed === 0 ? 0 : Math.max(0, height), warning: IN_AIR, bad: IN_AIR }
}

/** The tables whose numbers should all be some. */
const NUMBERS = ['ATT', 'XKF1', 'POS', 'RATE']

/**
 * How many numbers are none.
 *
 * @param log the log
 * @returns how many
 */
function notNumbers(log: Log): Found | null {
  const tables = NUMBERS.flatMap(name => log.tables.get(name) ?? log.tables.get(`${name}[0]`) ?? [])
  const none = tables.flatMap(table => table.columns.filter(column => column.texts === undefined))
    .reduce((sum, column) => sum + column.values.filter(value => Number.isNaN(value)).length, 0)

  return tables.length === 0 ? null : { value: none, warning: 1, bad: 1 }
}

/**
 * Whether a function of an output is a motor.
 *
 * @param use the function
 * @returns true when it is
 */
const isMotor = (use: number): boolean => (use >= MOTOR1 && use < MOTOR1 + 8) || (use >= MOTOR9 && use < MOTOR9 + 4)

/**
 * The outputs of a multirotor's motors.
 *
 * @param log the log
 * @returns the pulses (µs) of each, while it flies
 */
function motorsOf(log: Log): Float64Array[] {
  const params = paramsOf(log)
  const outputs = Array.from({ length: 14 }, (_, i) => i + 1)
    .filter(output => isMotor(params.get(`SERVO${output}_FUNCTION`) ?? 0))
  const columns = outputs.map(output => valuesOf(log, 'RCOU', `C${output}`)).filter(values => values.length > 0)
  const idle = (params.get('MOT_PWM_MIN') || 1000) + FLYING * 1000

  const means = columns[0]?.map((_, i) => meanOf(Float64Array.from(columns, one => one[i]!)))

  return columns.map(values => values.filter((_, i) => means![i]! > idle))
}

/**
 * How unlike the motors work, by the middles of what each was told.
 *
 * @param log the log
 * @returns µs between the most and the least
 */
function motors(log: Log): Found | null {
  const means = motorsOf(log).map(meanOf)

  if (means.length < 3 || Number.isNaN(means[0])) {
    return null
  }

  return { value: Math.max(...means) - Math.min(...means), warning: 75, bad: 150 }
}

/**
 * How far two accelerometers are apart, the quick changes smoothed out.
 *
 * @param log the log
 * @returns m/s²
 */
function accelerometers(log: Log): Found | null {
  const pairs = ['AccX', 'AccY', 'AccZ'].map(axis => [valuesOf(log, 'IMU[0]', axis), valuesOf(log, 'IMU[1]', axis)] as const)
  const count = Math.min(...pairs.flat().map(values => values.length))
  if (count < 2) {
    return null
  }
  const smooth = [0, 0, 0]
  let value = 0
  for (let i = 0; i < count; i += 1) {
    pairs.forEach(([a, b], axis) => {
      smooth[axis]! += (a[i]! - b[i]! - smooth[axis]!) * 0.02
    })
    value = Math.max(value, Math.hypot(...smooth))
  }

  return { value, warning: 0.75, bad: 1.5 }
}

/**
 * The share of the autopilot's loops that took too long.
 *
 * @param log the log
 * @returns percent
 */
function loops(log: Log): Found | null {
  const [late, all] = [valuesOf(log, 'PM', 'NLon'), valuesOf(log, 'PM', 'NL')]
  const total = meanOf(all)

  return total > 0 ? { value: meanOf(late) / total * 100, warning: 5, bad: 10 } : null
}

/**
 * How far a multirotor leaned beyond what it may.
 *
 * @param log the log
 * @returns degrees
 */
function lean(log: Log): Found | null {
  const params = paramsOf(log)
  // (ATC_ANGLE_MAX since ArduPilot 4.7; hundredths of a degree before)
  const most = params.get('ATC_ANGLE_MAX') ?? Number(params.get('ANGLE_MAX')) / 100
  const rolls = ['Roll', 'Pitch'].map(name => valuesOf(log, 'ATT', name))
  const far = rolls.reduce((worst, values) => values.reduce((max, value) => Math.max(max, Math.abs(value) || 0), worst), 0)

  return Number.isNaN(most) || far === 0 ? null : { value: Math.max(0, far - most), warning: 10, bad: 30 }
}

/**
 * The share of its flight a multirotor needed nearly all its thrust.
 *
 * @param log the log
 * @returns percent
 */
function thrust(log: Log): Found | null {
  const flying = valuesOf(log, 'CTUN', 'ThO').filter(value => value > FLYING)

  if (flying.length < 10) {
    return null
  }

  return { value: flying.filter(value => value > 0.9).length / flying.length * 100, warning: 2, bad: 10 }
}

/**
 * What is looked at in the log of a multirotor alone.
 *
 * @param look looks at it
 * @returns what looks at it
 */
function ofCopter(look: (log: Log) => Found | null): (log: Log) => Found | null {
  return log => (typeOf(log) === COPTER ? look(log) : null)
}

/** How far above its minimum (V) a voltage should stay. */
const ABOVE = 0.2

/**
 * Opens a time the vehicle was armed, or closes the one open.
 *
 * @param windows the times so far
 * @param open whether the last is open
 * @param time when it changed (µs)
 */
function toggle(windows: [number, number][], open: boolean, time: number): void {
  if (open) {
    windows.at(-1)![1] = time
  } else {
    windows.push([time, Infinity])
  }
}

/**
 * When the vehicle was armed: from each arming to the disarming after it. A log whose first ARM row is a disarming began armed;
 * one that ends armed is armed to its end.
 *
 * @param log the log
 * @returns the times (µs) each time it was armed began and ended
 */
function armedTimes(log: Log): (readonly [number, number])[] {
  const [states, times] = [valuesOf(log, 'ARM', 'ArmState'), valuesOf(log, 'ARM', 'TimeUS')]
  const windows: [number, number][] = states[0] === 0 ? [[-Infinity, Infinity]] : []

  states.forEach((state, i) => {
    const open = windows.at(-1)?.[1] === Infinity
    if ((state !== 0) !== open) {
      toggle(windows, open, times[i]!)
    }
  })

  return windows
}

/**
 * The lowest a voltage of the board fell while the vehicle was armed, against the least that ArduPilot arms with
 * (AP_Arming's board voltage checks), as Methodic Configurator's log analysis has it (5fc178dd).
 *
 * @param log the log
 * @param name the voltage's column of POWR
 * @param least the parameter of the least
 * @returns volts; null when it is not measured (NaN, or 0 before ArduPilot 4.4), or there is no least
 */
function voltage(log: Log, name: string, least: string): Found | null {
  const [values, times] = [valuesOf(log, 'POWR', name), valuesOf(log, 'POWR', 'TimeUS')]
  const windows = armedTimes(log)
  const armed = values.filter((value, i) => value > 0 && windows.some(([from, to]) => times[i]! >= from && times[i]! <= to))
  const bad = paramsOf(log).get(least) ?? 0

  return armed.length === 0 || !(bad > 0) ? null : { value: Math.min(...armed), warning: bad + ABOVE, bad, lower: true }
}

/** What is looked at. */
export const WHOLE_LOOKS = {
  ended, notNumbers, accelerometers, loops, motors: ofCopter(motors), lean: ofCopter(lean), thrust: ofCopter(thrust),
  boardVoltage: (log: Log) => voltage(log, 'Vcc', 'BRD_VBUS_MIN'),
  servoVoltage: (log: Log) => voltage(log, 'VServo', 'BRD_VSERVO_MIN'),
}
