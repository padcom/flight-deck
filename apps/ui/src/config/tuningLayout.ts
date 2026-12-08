// Where Mission Planner's tuning pages and GeoFence have their fields: boxes in columns, as its designer places them (the .resx
// files of ConfigArducopter, ConfigArduplane, ConfigArdurover and ConfigAC_Fence), by the names of its controls. Pure.
import type { HeadItem, PageDescriptor, ParamItem, Words } from './descriptor'

/** A box of fields. */
export interface LayoutBox {
  /** The group box whose words are its heading (none: fields without a box). */
  group?: string
  /** The controls of its fields, in order. */
  fields: readonly string[]
  /** How many fields are side by side. */
  across?: number
}

/** A place on the page, with boxes one under the other. */
export interface LayoutPlace {
  /** The column it starts in, from 1. */
  column: number
  /** The row it starts in, from 1. */
  row: number
  /** How many columns it takes. */
  columns?: number
  /** How many rows it takes. */
  rows?: number
  /** The boxes. */
  boxes: readonly LayoutBox[]
}

/** A page. */
export interface Layout {
  /** How many columns it has. */
  columns: number
  /** Whether a field the vehicle has no parameter for is left out (else it is empty). */
  present?: boolean
  /** The row where roll and pitch are locked together (none: they cannot be). */
  lock?: number
  /** What is where. */
  places: readonly LayoutPlace[]
}

/** A field of a page as it is drawn: with a parameter, or (the vehicle has none) empty. */
export interface DrawnField {
  /** The control's name. */
  control: string
  /** Its parameter's item, if the vehicle has it. */
  item?: ParamItem | undefined
  /** Its label. */
  label?: Words | undefined
}

/** A box as it is drawn. */
export interface DrawnBox extends Omit<LayoutBox, 'fields'> {
  /** Its heading. */
  heading?: Words | undefined
  /** Its fields. */
  fields: DrawnField[]
}

/** A place as it is drawn. */
export interface DrawnPlace extends Omit<LayoutPlace, 'boxes'> {
  /** Its boxes. */
  boxes: DrawnBox[]
}

/**
 * The fields of one thing, by the ends of their controls' names.
 *
 * @param start what the names start with
 * @param ends the ends
 * @returns the names
 */
const named = (start: string, ...ends: string[]): string[] => ends.map(end => start + end)

/** The fields of a controller. */
const PID = ['P', 'I', 'D', 'IMAX'] as const

/**
 * A box.
 *
 * @param group the group box
 * @param fields its fields
 * @param across how many are side by side
 * @returns the box
 */
const box = (group: string, fields: readonly string[], across = 1): LayoutBox => ({ group, fields, across })

/**
 * The place of a box or more.
 *
 * @param column the column
 * @param row the row
 * @param boxes the boxes
 * @returns the place
 */
const place = (column: number, row: number, ...boxes: LayoutBox[]): LayoutPlace => ({ column, row, boxes })

/**
 * The box of an axis's rate controller.
 *
 * @param group the group box
 * @param axis the axis
 * @returns the box
 */
const rate = (group: string, axis: string): LayoutBox => box(group, [
  ...named(`RATE_${axis}_`, ...PID, 'FILT'), ...named(`ATC_RAT_${axis}_`, 'FLTD', 'FLTT'),
])

/** Extended Tuning of a copter (and of a plane that hovers). */
const COPTER: Layout = {
  columns: 4,
  lock: 2,
  places: [
    place(1, 1, box('groupBox22', ['STB_RLL_P', 'mavlinkNumericUpDownatc_accel_r_max'])),
    place(2, 1, box('groupBox21', ['STB_PIT_P', 'mavlinkNumericUpDownatc_accel_p_max'])),
    place(3, 1, box('groupBox20', ['STB_YAW_P', 'mavlinkNumericUpDownatc_accel_y_max'])),
    place(4, 1, box('groupBox19', ['HLD_LAT_P', 'mavlinkNumericUpDownatc_input_tc'])),
    place(1, 3, rate('groupBox25', 'RLL')),
    place(2, 3, rate('groupBox24', 'PIT')),
    place(3, 3, rate('groupBox23', 'YAW')),
    place(4, 3, box('groupBox1', named('LOITER_LAT_', ...PID)), box('groupBox3', named('INS_', 'GYRO_FILTER', 'ACCEL_FILTER'))),
    place(1, 4, box('groupBox2', named('THR_ACCEL_', ...PID))),
    place(2, 4, box('groupBox5', ['THR_RATE_P']), { fields: ['TUNE', 'TUNE_LOW', 'TUNE_HIGH'] }),
    {
      ...place(3, 4, box('groupBox7', ['THR_ALT_P']), { fields: [6, 7, 8, 9, 10].map(n => `CH${n}_OPTION`) }),
      rows: 2,
    },
    { ...place(4, 4, box('groupBox4', named('WPNAV_', 'SPEED', 'RADIUS', 'SPEED_UP', 'SPEED_DN', 'LOIT_SPEED'))), rows: 2 },
    { ...place(1, 5, box('groupBox6', named('INS_LOG_BAT_', 'MASK', 'OPT'), 2)), columns: 2 },
    place(1, 6, box('groupBox8', named('INS_NOTCH_', 'ENABLE', 'FREQ', 'BW', 'ATT'))),
    {
      ...place(2, 6, box('groupBox9', named('INS_HNTCH_', 'ENABLE', 'ATT', 'MODE', 'BW', 'REF', 'OPTS', 'FREQ', 'HMNCS'), 2)),
      columns: 2,
    },
  ],
}

/** Basic Tuning of a plane, by column. */
const PLANE: readonly (readonly LayoutBox[])[] = [
  [
    box('groupBox8', named('RLL2SRV_', ...PID)),
    box('groupBox4', named('NAVL1_', 'PERIOD', 'DAMPING')),
    box('groupBox5', named('TECS_', 'CLMB_MAX', 'SINK_MIN', 'SINK_MAX', 'PTCH_DAMP', 'TIME_CONST')),
    box('groupBox14', named('ENRGY2THR_', ...PID)),
  ],
  [
    box('groupBox9', named('PTCH2SRV_', ...PID)),
    box('groupBox12', named('ARSP2PTCH_', ...PID)),
    box('groupBox16', named('KFF_', 'PTCH2THR', 'RDDRMIX')),
    box('groupBox2', named('LIM_', 'ROLL_CD', 'PITCH_MAX', 'PITCH_MIN')),
  ],
  [
    box('groupBox10', named('YAW2SRV_', 'RLL', 'INT', 'DAMP', 'IMAX')),
    box('groupBox13', named('ALT2PTCH_', ...PID)),
    box('groupBox3', ['TRIM_THROTTLE', ...named('THR_', 'MIN', 'MAX', 'SLEWRATE')]),
    box('groupBox1', ['TRIM_ARSPD_CM', ...named('ARSPD_', 'FBW_MIN', 'FBW_MAX', 'RATIO')]),
  ],
]

/** Basic Tuning of a rover, by column. */
const ROVER: readonly (readonly LayoutBox[])[] = [
  [
    box('groupBox5', [...named('STEER2SRV_', ...PID), 'ATC_STR_RAT_FF']),
    box('groupBox2', ['TURN_RADIUS']),
    { fields: [7, 8, 9, 10].map(n => `CH${n}_OPTION`) },
  ],
  [
    box('groupBox14', [...named('SPEED2THR_', ...PID), 'ATC_ACCEL_MAX', 'ATC_BRAKE', 'CRUISE_SPEED', 'CRUISE_THROTTLE']),
    box('groupBox3', ['MOT_PWM_TYPE', 'THR_MIN', 'THR_MAX']),
  ],
  [
    box('groupBox4', ['WP_SPEED', 'WP_RADIUS', 'WP_OVERSHOOT', 'TURN_G_MAX', 'NAVL1_PERIOD', 'NAVL1_DAMPING']),
    box('groupBox1', named('SONAR_', 'TRIGGER_CM', 'TURN_ANGLE', 'TURN_TIME', 'DEBOUNCE')),
  ],
]

/** GeoFence: whether it is on, its type, what is done, the highest, the lowest, the radius, and how high the return is. */
const FENCE: readonly (readonly LayoutBox[])[] = [
  [{
    fields: [
      'mavlinkCheckBox1', 'mavlinkComboBox1', 'mavlinkComboBox2', ...named('mavlinkNumericUpDown', '1', '4', '2', '3'),
    ],
  }],
]

/** FailSafe: what is done without a battery, the radio, or the ground station. */
const FAILSAFE: readonly (readonly LayoutBox[])[] = [
  [
    box('groupBox4', [
      ...named('mavlinkNumericUpDown', 'low_voltage', 'FS_BATT_MAH', 'BATT_LOW_TIMER'), 'mavlinkComboBoxfs_batt_enable',
    ]),
    box('groupBox2', [
      'mavlinkComboBox_fs_thr_enable',
      'mavlinkNumericUpDownfs_thr_value',
      'mavlinkNumericUpDownthr_fs_value',
      'mavlinkCheckBoxthr_fs',
      'mavlinkCheckBoxthr_fs_action',
    ]),
    box('groupBox3', named('mavlinkCheckBox', 'FS_GCS_ENABLE', 'gcs_fs', 'short_fs', 'long_fs')),
  ],
]

/**
 * A page that is columns of boxes.
 *
 * @param columns the columns
 * @returns the page
 */
function inColumns(columns: readonly (readonly LayoutBox[])[]): Layout {
  return { columns: columns.length, places: columns.map((boxes, i) => place(i + 1, 1, ...boxes)) }
}

/** The pages, by Mission Planner's screen. */
export const LAYOUTS = {
  ConfigAC_Fence: inColumns(FENCE), ConfigFailSafe: { ...inColumns(FAILSAFE), present: true },
  ConfigArducopter: COPTER, ConfigArduplane: inColumns(PLANE), ConfigArdurover: inColumns(ROVER),
} as const satisfies Record<string, Layout>

/**
 * The parameter items of a page, by their controls.
 *
 * @param page the page
 * @returns them
 */
const byControl = (page: PageDescriptor): Map<string, ParamItem> => new Map(page.items
  .flatMap(item => (item.kind === 'param' ? [[item.control, item] as const] : [])))

/**
 * Whether the vehicle has anything of a box.
 *
 * @param drawn the box
 * @returns true when it does
 */
const isFilled = (drawn: DrawnBox): boolean => drawn.fields.some(({ item }) => item !== undefined)

/**
 * A layout filled in for a vehicle: a box it has nothing for is left out, a field it does not have is there but empty.
 *
 * @param layout the layout
 * @param page the page for the vehicle
 * @param whole the page for a vehicle that has everything (the labels of the fields that are empty)
 * @returns what is where
 */
export function laidOut(layout: Layout, page: PageDescriptor, whole: PageDescriptor): DrawnPlace[] {
  const [own, all] = [byControl(page), byControl(whole)]
  const heads = new Map(page.items.filter((item): item is HeadItem => item.kind === 'head').map(({ id, label }) => [id, label]))
  const field = (control: string): DrawnField => ({ control, item: own.get(control), label: all.get(control)?.label })
  const shown = ({ item }: DrawnField): boolean => item !== undefined || layout.present !== true
  const drawn = (one: LayoutBox): DrawnBox => ({
    ...one, heading: heads.get(one.group ?? ''), fields: one.fields.map(field).filter(shown),
  })

  const filled = (boxes: readonly LayoutBox[]): DrawnBox[] => boxes.map(drawn).filter(isFilled)

  return layout.places.map(one => ({ ...one, boxes: filled(one.boxes) })).filter(({ boxes }) => boxes.length > 0)
}
