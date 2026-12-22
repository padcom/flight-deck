// What a log shows that deserves a look: vibration, the compass, the GPS, the power, the EKF and the errors the vehicle noted.
// The limits are those ArduPilot's own documentation gives.
import { WHOLE_LOOKS } from './looks'
import { type Log, columnOf } from './table'

/** Something found. */
export interface Finding {
  /** What was looked at. */
  id: 'vibration' | 'clipping' | 'compass' | 'satellites' | 'hdop' | 'ekf' | 'power' | 'errors' | keyof typeof WHOLE_LOOKS
  /** How it stands. */
  standing: 'good' | 'warning' | 'bad'
  /** The number it stands by. */
  value: number
}

/** A part of a share that must be past a limit for it to count: a single spike does not. */
const SHARE = 0.99

/**
 * The values of the columns a log has.
 *
 * @param log the log
 * @param fields the columns, each its table and name
 * @returns the values of each
 */
function valuesOf(log: Log, fields: readonly [string, string][]): Float64Array[] {
  return fields.flatMap(([table, name]) => columnOf(log, table, name)?.column.values ?? [])
}

/**
 * The value a share of all are at or under.
 *
 * @param values the values
 * @param share the share
 * @returns the value
 */
function quantile(values: Float64Array, share: number): number {
  const sorted = values.filter(value => !Number.isNaN(value)).sort()

  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? Number.NaN
}

/**
 * How a value stands that should be small.
 *
 * @param value the value
 * @param warning where it is too great
 * @param bad where it is much too great
 * @returns how it stands
 */
function small(value: number, warning: number, bad: number): Finding['standing'] {
  if (value >= bad) {
    return 'bad'
  }

  return value >= warning ? 'warning' : 'good'
}

/**
 * The greatest of columns, without the spikes.
 *
 * @param columns the columns
 * @returns the greatest
 */
const greatest = (columns: readonly Float64Array[]): number => Math.max(...columns.map(values => quantile(values, SHARE)))

/**
 * The strengths of the magnetic field.
 *
 * @param axes its three axes
 * @returns the strengths
 */
function strengths(axes: readonly Float64Array[]): Float64Array {
  const [x, y, z] = axes

  return x!.map((value, i) => Math.hypot(value, y![i]!, z![i]!))
}

/**
 * How much a set of values spreads, for their middle.
 *
 * @param values the values
 * @returns the share
 */
function spread(values: Float64Array): number {
  return (quantile(values, 0.95) - quantile(values, 0.05)) / quantile(values, 0.5)
}

/** Something looked at. */
interface Look {
  id: Finding['id']
  /** The columns it needs: one at least, or all. */
  fields: [string, string][]
  all?: boolean
  /** Makes the finding of them. */
  look: (columns: Float64Array[]) => Omit<Finding, 'id'> | null
}

/** What is looked at. */
const LOOKS: readonly Look[] = [
  {
    id: 'vibration', fields: [['VIBE', 'VibeX'], ['VIBE', 'VibeY'], ['VIBE', 'VibeZ']], look: columns => {
      const value = greatest(columns)

      return { value, standing: small(value, 30, 60) }
    },
  },
  {
    id: 'clipping', fields: [['VIBE', 'Clip'], ['VIBE', 'Clip0'], ['VIBE', 'Clip1']], look: columns => {
      const value = Math.max(...columns.map(clips => (clips.at(-1) ?? 0) - (clips[0] ?? 0)))

      return { value, standing: small(value, 1, 100) }
    },
  },
  {
    id: 'compass', fields: [['MAG', 'MagX'], ['MAG', 'MagY'], ['MAG', 'MagZ']], all: true, look: columns => {
      const value = spread(strengths(columns)) * 100

      return { value, standing: small(value, 30, 60) }
    },
  },
  {
    id: 'satellites', fields: [['GPS', 'NSats']], look: ([count]) => {
      const value = quantile(count!, 0.05)

      return { value, standing: small(-value, -8, -6) }
    },
  },
  {
    id: 'hdop', fields: [['GPS', 'HDop']], look: columns => {
      const value = quantile(columns[0]!, 0.95)

      return { value, standing: small(value, 1.5, 2.5) }
    },
  },
  {
    id: 'ekf', fields: [['XKF4', 'SV'], ['XKF4', 'SP'], ['XKF4', 'SH'], ['XKF4', 'SM']], look: columns => {
      const value = greatest(columns)

      return { value, standing: small(value, 0.8, 1) }
    },
  },
  {
    id: 'power', fields: [['POWR', 'Vcc']], look: columns => {
      // NaN or 0 where the board does not measure it (0 before ArduPilot 4.4).
      const measured = columns[0]!.filter(volts => volts > 0)
      const value = quantile(measured, 0.95) - quantile(measured, 0.05)

      return measured.length === 0 ? null : { value, standing: small(value, 0.15, 0.4) }
    },
  },
  {
    id: 'errors', fields: [['ERR', 'ECode']], look: columns => {
      const value = columns[0]!.filter(code => code !== 0).length

      return { value, standing: small(value, 1, 1) }
    },
  },
]

/**
 * What a log shows that can be looked at.
 *
 * @param log the log
 * @returns the findings, the worst first
 */
export function findings(log: Log): Finding[] {
  const order = ['bad', 'warning', 'good']

  const whole = Object.entries(WHOLE_LOOKS).flatMap(([id, look]): Finding[] => {
    const found = look(log)

    const sign = found?.lower === true ? -1 : 1

    return found === null
      ? []
      : [{
        id: id as Finding['id'], value: found.value,
        standing: small(sign * found.value, sign * found.warning, sign * found.bad),
      }]
  })
  const ofFields = LOOKS.flatMap(({ id, fields, all, look }) => {
    const columns = valuesOf(log, fields).filter(values => values.length > 0)

    const found = columns.length < (all === true ? fields.length : 1) ? null : look(columns)

    return found === null ? [] : [{ id, ...found }]
  })

  return [...ofFields, ...whole].sort((a, b) => order.indexOf(a.standing) - order.indexOf(b.standing))
}
