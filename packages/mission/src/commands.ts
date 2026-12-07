// The commands edited by name: what each is called, whether it has a place, and the fields of its form.
import type { CommandDef, Field, PlaceUse, VehicleFamily } from './commandTypes'
import type { PlanItem } from './model'

/** A parameter of an item: the first four, and the fifth to seventh, where a command without a place keeps numbers of its own. */
type Slot = 'p1' | 'p2' | 'p3' | 'p4' | 'lat' | 'lon' | 'alt'

/**
 * A field that is one of the seven parameters, as it is.
 *
 * @param id the field's id
 * @param slot which parameter
 * @param extra the rest of the field
 * @returns the field
 */
export function param(id: string, slot: Slot, extra: Partial<Field> = {}): Field {
  return {
    id,
    labelKey: `plan.field.${id}`,
    kind: 'number',
    // (a command without a place keeps numbers of its own there: a place that is not set is its 0)
    read: item => (slot.startsWith('p') ? item[slot] : item[slot] ?? 0),
    write: (_item, value) => ({ [slot]: value }),
    ...extra,
  }
}

/**
 * A field of a few choices, one of the seven parameters.
 *
 * @param id the field's id
 * @param slot which parameter
 * @param choices the values and the messages that name them
 * @param extra the rest of the field
 * @returns the field
 */
function pick(id: string, slot: Slot, choices: readonly [number, string][], extra: Partial<Field> = {}): Field {
  const named = choices.map(([value, name]) => ({ value, labelKey: `plan.choice.${name}` }))

  return param(id, slot, { kind: 'choice', choices: named, ...extra })
}

/**
 * A loiter's radius: the size of the third parameter, whose sign is the direction (a negative one turns counter-clockwise).
 *
 * @param slot which parameter (default: the third)
 * @returns the field
 */
function radius(slot: 'p2' | 'p3' = 'p3'): Field {
  return {
    id: 'radius',
    labelKey: 'plan.field.radius',
    unit: 'm',
    kind: 'number',
    keep: 'whole',
    min: 0,
    read: item => (item[slot] === null ? null : Math.abs(item[slot])),
    write: (item, value) => ({ [slot]: value === null ? null : value * ((item[slot] ?? 1) < 0 ? -1 : 1) }),
  }
}

/**
 * A loiter's direction: the sign of the third parameter.
 *
 * @param slot which parameter (default: the third)
 * @returns the field
 */
function direction(slot: 'p2' | 'p3' = 'p3'): Field {
  return {
    id: 'direction',
    labelKey: 'plan.field.direction',
    kind: 'choice',
    choices: [{ value: 1, labelKey: 'plan.choice.clockwise' }, { value: -1, labelKey: 'plan.choice.counterClockwise' }],
    read: item => ((item[slot] ?? 1) < 0 ? -1 : 1),
    write: (item, value) => {
      const size = Math.abs(item[slot] ?? 0)

      return { [slot]: value === -1 ? -size : size }
    },
  }
}

/** The whole seconds a vehicle holds or loiters for. */
const SECONDS = { unit: 's', keep: 'whole', min: 0, max: 65535 } as const

/** What every parameter that a command does not use says. */
export const ZEROS = { p1: 0, p2: 0, p3: 0, p4: 0 }
/** The yaw of a waypoint, a loiter, a land and a takeoff may be left out. */
const NO_YAW = { p4: null }
const YES_NO: readonly [number, string][] = [[1, 'yes'], [0, 'no']]
const EXIT: readonly [number, string][] = [[0, 'exitCentre'], [1, 'exitTangent']]

/**
 * A command that flies to a place at an altitude.
 *
 * @param command the MAV_CMD
 * @param id the short id
 * @param fields its form
 * @param fresh what a new one is
 * @returns the command
 */
function flies(command: number, id: string, fields: readonly Field[], fresh: Partial<PlanItem>): CommandDef {
  return { command, id, nav: true, place: 'required', altitude: true, fields, fresh: { ...ZEROS, ...fresh } }
}

/**
 * A command of the mission's own frame, with no place.
 *
 * @param command the MAV_CMD
 * @param id the short id
 * @param fields its form
 * @param fresh what a new one is
 * @returns the command
 */
function does(command: number, id: string, fields: readonly Field[], fresh: Partial<PlanItem>): CommandDef {
  return { command, id, nav: false, place: 'none', altitude: false, fields, fresh: { ...ZEROS, ...fresh } }
}

/**
 * A command only some vehicles know.
 *
 * @param only the vehicles
 * @param def the command
 * @returns the command
 */
function onlyFor(only: readonly VehicleFamily[], def: CommandDef): CommandDef {
  return { ...def, only }
}

/**
 * A command that does not fly there but has a place.
 *
 * @param command the MAV_CMD
 * @param id the short id
 * @param place whether it needs the place
 * @param fields its form
 * @returns the command
 */
function marks(command: number, id: string, place: PlaceUse, fields: readonly Field[] = []): CommandDef {
  return { command, id, nav: false, place, altitude: place !== 'none', fields, fresh: ZEROS }
}

/**
 * A command the vehicle takes its time for, without a place.
 *
 * @param command the MAV_CMD
 * @param id the short id
 * @param fields its form
 * @param fresh what a new one is
 * @returns the command
 */
function lasts(command: number, id: string, fields: readonly Field[], fresh: Partial<PlanItem>): CommandDef {
  return { ...does(command, id, fields, fresh), nav: true }
}

/** MAV_CMD_DO_SET_HOME and MAV_CMD_DO_SET_ROI. */
export const SET_HOME = 179

export const ROI = 201

/** The first parameter that says a command takes the place given with it: home "given here" (0), a ROI at "a place" (3). */
export const NAMES_A_PLACE: Partial<Record<number, number>> = { [SET_HOME]: 0, [ROI]: 3 }
/** A whole number the vehicle keeps, of at least `min`. */
const WHOLE = { keep: 'whole', min: 0 } as const
const SPEED_TYPE: readonly [number, string][] = [[1, 'groundSpeed'], [0, 'airSpeed'], [2, 'climbSpeed'], [3, 'descentSpeed']]
const HOME_FROM: readonly [number, string][] = [[0, 'givenPlace'], [1, 'whereItIs']]
// (mode 2, "an item", needs a second parameter that the vehicle does not keep for this command: it is not offered)
const ROI_MODE: readonly [number, string][] = [[0, 'roiNone'], [1, 'roiNext'], [3, 'roiPlace']]

const ON_OFF: readonly [number, string][] = [[1, 'on'], [0, 'off']]
const FROM_TO: readonly [number, string][] = [[0, 'absolute'], [1, 'relative']]
const TURNS: readonly [number, string][] = [[0, 'shortest'], [1, 'clockwise'], [-1, 'counterClockwise']]
const CAMERA: readonly [number, string][] = [[0, 'cameraAll'], [1, 'cameraFirst'], [2, 'cameraSecond']]
const LENS: readonly [number, string][] = [
  [0, 'lensDefault'], [1, 'lensColour'], [2, 'lensInfrared'], [3, 'lensNdvi'], [4, 'lensWide'],
]
const ZOOM: readonly [number, string][] = [[1, 'zoomRate'], [2, 'zoomPercent']]
const FOCUS: readonly [number, string][] = [[1, 'focusRate'], [2, 'focusPercent'], [4, 'focusAuto']]
const POSITIONS: readonly [number, string][] = [[0, 'switchLow'], [1, 'switchMiddle'], [2, 'switchHigh']]
const SECONDS_ANY = { unit: 's', min: 0 } as const
const METRES = { unit: 'm', min: 0 } as const
const DEGREES = { unit: '°' } as const
const PLANE: readonly VehicleFamily[] = ['plane']
const COPTER: readonly VehicleFamily[] = ['copter']
const ROVER: readonly VehicleFamily[] = ['rover']
const FLYING: readonly VehicleFamily[] = ['copter', 'plane']
const HOVERING: readonly VehicleFamily[] = ['copter', 'sub']
const UNDER_WAY: readonly VehicleFamily[] = ['copter', 'rover', 'sub']
const NOT_ROVER: readonly VehicleFamily[] = ['copter', 'plane', 'sub']

/** The commands edited by name, in the order a menu lists them. */
export const COMMANDS: readonly CommandDef[] = [
  {
    command: 22,
    id: 'takeoff',
    nav: true,
    place: 'optional',
    altitude: true,
    only: NOT_ROVER,
    fields: [param('takeoffPitch', 'p1', { unit: '°', keep: 'whole', min: 0, max: 90, only: PLANE })],
    fresh: { ...ZEROS, ...NO_YAW, alt: 10 },
  },
  flies(
    16,
    'waypoint',
    [
      param('holdTime', 'p1', { ...SECONDS, only: UNDER_WAY }),
      param('acceptance', 'p2', { ...METRES, keep: 'whole', max: 255, only: PLANE }),
      param('passBy', 'p3', { ...METRES, keep: 'whole', max: 255, only: PLANE }),
    ],
    NO_YAW,
  ),
  onlyFor(HOVERING, flies(82, 'spline', [param('holdTime', 'p1', SECONDS)], {})),
  onlyFor(COPTER, flies(36, 'arc', [param('arcAngle', 'p1', { unit: '°', keep: 'whole', min: -360, max: 360 })], { p1: 90 })),
  flies(17, 'loiterUnlimited', [radius(), direction()], { ...NO_YAW, p3: 20 }),
  flies(
    18,
    'loiterTurns',
    [param('turns', 'p1', { min: 0, max: 255 }), radius(), direction(), pick('exit', 'p4', EXIT)],
    { p1: 1, p3: 20 },
  ),
  flies(19, 'loiterTime', [param('loiterTime', 'p1', SECONDS), direction(), pick('exit', 'p4', EXIT)], { p1: 30, p3: 1 }),
  { command: 20, id: 'returnHome', nav: true, place: 'none', altitude: false, fields: [], fresh: ZEROS },
  {
    command: 21,
    id: 'land',
    nav: true,
    place: 'optional',
    altitude: false,
    only: NOT_ROVER,
    fields: [param('abortAlt', 'p1', { ...METRES, keep: 'whole', only: PLANE })],
    fresh: { ...ZEROS, ...NO_YAW, alt: 0 },
  },
  onlyFor(FLYING, flies(
    31, 'loiterToAlt', [radius('p2'), direction('p2'), pick('exit', 'p4', EXIT, { only: PLANE })], { p2: 20 },
  )),
  onlyFor(PLANE, {
    ...lasts(30, 'continueAlt', [pick('climbing', 'p1', [[0, 'altNear'], [1, 'altAbove'], [2, 'altBelow']])], {}),
    altitude: true,
  }),
  onlyFor(PLANE, { ...lasts(84, 'vtolTakeoff', [], { alt: 20 }), altitude: true }),
  onlyFor(PLANE, {
    ...flies(85, 'vtolLand', [pick('landOption', 'p1', [[0, 'landUsual'], [1, 'landSpiral'], [2, 'landApproach']])], { alt: 0 }),
    place: 'optional', altitude: false,
  }),
  onlyFor(FLYING, {
    ...flies(94, 'payloadPlace', [param('placeDescent', 'p1', METRES)], { alt: 0, p1: 10 }), place: 'optional',
  }),
  lasts(
    93,
    'delay',
    [
      param('delay', 'p1', { unit: 's', min: -1 }),
      param('untilHour', 'p2', { keep: 'whole', min: -1, max: 23 }),
      param('untilMinute', 'p3', { keep: 'whole', min: -1, max: 59 }),
      param('untilSecond', 'p4', { keep: 'whole', min: -1, max: 59 }),
    ],
    { p1: 5, p2: -1, p3: -1, p4: -1 },
  ),
  onlyFor(COPTER, lasts(
    42703,
    'attitudeTime',
    [
      param('attitudeTime', 'p1', SECONDS),
      param('roll', 'p2', { unit: '°', keep: 'whole', min: -180, max: 180 }),
      param('pitch', 'p3', { unit: '°', keep: 'whole', min: -90, max: 90 }),
      param('yaw', 'p4', { unit: '°', keep: 'whole', min: -180, max: 360 }),
      param('climbRate', 'lat', { unit: 'm/s', keep: 'whole' }),
    ],
    { p1: 5 },
  )),
  onlyFor(PLANE, lasts(
    83,
    'altitudeWait',
    [
      param('waitAltitude', 'p1', { unit: 'm' }),
      param('waitDescent', 'p2', { unit: 'm/s' }),
      param('wiggleTime', 'p3', SECONDS_ANY),
    ],
    {},
  )),
  onlyFor(ROVER, lasts(
    213,
    'yawSpeed',
    [param('heading', 'p1', DEGREES), param('speed', 'p2', { unit: 'm/s' }), pick('angleFrom', 'p3', FROM_TO)],
    {},
  )),
  onlyFor(UNDER_WAY, lasts(92, 'guidedEnable', [pick('guided', 'p1', ON_OFF)], { p1: 1 })),
  onlyFor(UNDER_WAY, does(
    222,
    'guidedLimits',
    [
      param('guidedTime', 'p1', SECONDS),
      param('altLeast', 'p2', { unit: 'm' }),
      param('altMost', 'p3', { unit: 'm' }),
      param('awayMost', 'p4', METRES),
    ],
    {},
  )),
  lasts(
    42702,
    'scriptTime',
    [
      param('scriptCommand', 'p1', WHOLE),
      param('timeout', 'p2', SECONDS),
      param('arg1', 'p3'),
      param('arg2', 'p4'),
      param('arg3', 'lat', { keep: 'whole' }),
      param('arg4', 'lon', { keep: 'whole' }),
    ],
    {},
  ),
  does(217, 'scriptMessage', [param('scriptId', 'p1', WHOLE), param('arg1', 'p2'), param('arg2', 'p3'), param('arg3', 'p4')], {}),
  does(112, 'conditionDelay', [param('delay', 'p1', { unit: 's', min: 0 })], { p1: 5 }),
  does(114, 'conditionDistance', [param('conditionDistance', 'p1', METRES)], { p1: 10 }),
  onlyFor(HOVERING, does(
    115,
    'conditionYaw',
    [
      param('heading', 'p1', DEGREES),
      param('turnRate', 'p2', { unit: '°/s', min: 0 }),
      pick('turnTo', 'p3', TURNS),
      pick('angleFrom', 'p4', FROM_TO),
    ],
    {},
  )),
  does(
    177,
    'jump',
    [param('jumpTo', 'p1', { keep: 'whole', min: 1 }), param('jumpTimes', 'p2', { keep: 'whole', min: -1 })],
    { p1: null, p2: 1 },
  ),
  does(600, 'tag', [param('tag', 'p1', { keep: 'whole', min: 1, max: 65535 })], { p1: 1 }),
  does(
    601,
    'jumpTag',
    [param('tag', 'p1', { keep: 'whole', min: 1, max: 65535 }), param('jumpTimes', 'p2', { keep: 'whole', min: -1 })],
    { p1: 1, p2: 1 },
  ),
  onlyFor(FLYING, marks(189, 'landStart', 'optional')),
  onlyFor(FLYING, marks(188, 'returnStart', 'optional')),
  does(215, 'resumeDistance', [param('resumeDistance', 'p1', { ...METRES, keep: 'whole' })], { p1: 10 }),
  does(
    178,
    'speed',
    [
      pick('speedType', 'p1', SPEED_TYPE),
      // (-1: the speed, or the throttle, stays as it is)
      param('speed', 'p2', { unit: 'm/s', min: -2 }),
      param('throttle', 'p3', { unit: '%', min: -1, max: 100 }),
    ],
    { p1: 1, p2: 5 },
  ),
  {
    command: 179,
    id: 'setHome',
    nav: false,
    place: 'optional',
    altitude: true,
    fields: [pick('homeFrom', 'p1', HOME_FROM)],
    fresh: ZEROS,
  },
  does(207, 'fence', [pick('fence', 'p1', [[1, 'on'], [0, 'off'], [2, 'floorOff']])], { p1: 1 }),
  onlyFor(PLANE, does(212, 'autotune', [pick('onOff', 'p1', ON_OFF)], { p1: 1 })),
  onlyFor(PLANE, does(210, 'inverted', [pick('onOff', 'p1', ON_OFF)], { p1: 1 })),
  onlyFor(PLANE, does(3000, 'transition', [pick('transition', 'p1', [[3, 'multicopter'], [4, 'fixedWing']])], { p1: 4 })),
  onlyFor(ROVER, does(194, 'reverse', [pick('reverse', 'p1', [[0, 'forwards'], [1, 'backwards']])], {})),
  does(181, 'relay', [param('relay', 'p1', WHOLE), pick('relayState', 'p2', YES_NO)], { p2: 1 }),
  does(
    183,
    'servo',
    [
      param('channel', 'p1', { keep: 'whole', min: 1, max: 32 }),
      param('pwm', 'p2', { unit: 'µs', keep: 'whole', min: 500, max: 2500 }),
    ],
    { p1: 5, p2: 1500 },
  ),
  does(
    182,
    'repeatRelay',
    [param('relay', 'p1', WHOLE), param('times', 'p2', WHOLE), param('cycle', 'p3', SECONDS_ANY)],
    { p2: 1, p3: 1 },
  ),
  does(
    184,
    'repeatServo',
    [
      param('channel', 'p1', { keep: 'whole', min: 1, max: 32 }),
      param('pwm', 'p2', { unit: 'µs', keep: 'whole', min: 500, max: 2500 }),
      param('times', 'p3', WHOLE),
      param('cycle', 'p4', SECONDS_ANY),
    ],
    { p1: 5, p2: 1500, p3: 1, p4: 1 },
  ),
  does(218, 'auxFunction', [param('auxFunction', 'p1', WHOLE), pick('switchAt', 'p2', POSITIONS)], { p2: 2 }),
  does(211, 'gripper', [param('gripper', 'p1', WHOLE), pick('gripperDoes', 'p2', [[0, 'release'], [1, 'grab']])], {}),
  onlyFor(COPTER, does(
    42600,
    'winch',
    [
      param('winch', 'p1', WHOLE),
      pick('winchDoes', 'p2', [[0, 'winchRelax'], [1, 'winchLength'], [2, 'winchRate']]),
      param('winchLength', 'p3', { unit: 'm' }),
      param('winchRate', 'p4', { unit: 'm/s' }),
    ],
    {},
  )),
  does(216, 'sprayer', [pick('onOff', 'p1', ON_OFF)], { p1: 1 }),
  onlyFor(FLYING, does(208, 'parachute', [pick('parachute', 'p1', [[0, 'off'], [1, 'on'], [2, 'release']])], { p1: 1 })),
  onlyFor(FLYING, does(
    223,
    'engine',
    [
      pick('engine', 'p1', [[1, 'start'], [0, 'stop']]),
      pick('coldStart', 'p2', YES_NO),
      param('engineHeight', 'p3', METRES),
      pick('engineDisarmed', 'p4', YES_NO),
    ],
    { p1: 1 },
  )),
  {
    command: 201,
    id: 'roi',
    nav: false,
    place: 'optional',
    altitude: true,
    fields: [pick('roiMode', 'p1', ROI_MODE)],
    fresh: { ...ZEROS, p1: 3 },
  },
  marks(195, 'roiLocation', 'required', [param('gimbal', 'p1', WHOLE)]),
  does(197, 'roiNone', [param('gimbal', 'p1', WHOLE)], {}),
  does(205, 'mount', [param('pitch', 'p1', DEGREES), param('roll', 'p2', DEGREES), param('yaw', 'p3', DEGREES)], {}),
  does(
    1000,
    'gimbal',
    [
      // (turning at a rate needs angles that are left out, which a mission must not have)
      param('pitch', 'p1', DEGREES),
      param('yaw', 'p2', DEGREES),
      pick('yawLock', 'lat', [[0, 'yawFollow'], [16, 'yawLock']]),
      param('gimbal', 'alt', WHOLE),
    ],
    {},
  ),
  does(
    2000,
    'imageStart',
    [pick('camera', 'p1', CAMERA), param('imageEvery', 'p2', SECONDS_ANY), param('imageCount', 'p3', WHOLE)],
    { p3: 1 },
  ),
  does(2001, 'imageStop', [pick('camera', 'p1', CAMERA)], {}),
  does(2500, 'videoStart', [param('stream', 'p1', WHOLE)], {}),
  does(2501, 'videoStop', [param('stream', 'p1', WHOLE)], {}),
  does(531, 'zoom', [pick('zoomBy', 'p1', ZOOM), param('zoom', 'p2')], { p1: 2 }),
  does(532, 'focus', [pick('focusBy', 'p1', FOCUS), param('focus', 'p2')], { p1: 4 }),
  does(534, 'cameraSource', [pick('camera', 'p1', CAMERA), pick('lensFirst', 'p2', LENS), pick('lensSecond', 'p3', LENS)], {}),
  does(
    203,
    'camera',
    [
      pick('cameraShutter', 'lat', YES_NO),
      param('cameraZoom', 'p2', WHOLE),
      param('cameraStep', 'p3', { keep: 'whole' }),
      param('cameraFocus', 'p4', WHOLE),
      param('cameraSession', 'p1', WHOLE),
    ],
    { lat: 1, lon: 0 },
  ),
  does(
    202,
    'cameraConfigure',
    [
      param('cameraMode', 'p1', WHOLE),
      param('shutterSpeed', 'p2', WHOLE),
      param('aperture', 'p3', { min: 0 }),
      param('iso', 'p4', WHOLE),
      param('exposure', 'lat', WHOLE),
      param('cutoff', 'alt', { min: 0 }),
    ],
    {},
  ),
  does(
    206,
    'cameraDistance',
    [param('cameraEvery', 'p1', { unit: 'm', min: 0 }), pick('cameraNow', 'p3', YES_NO)],
    { p1: 20, p3: 1 },
  ),
]
