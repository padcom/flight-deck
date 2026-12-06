// Mission Planner's Frame Type pages, their logic: ConfigFrameClassType (Copter 3.5 and later: FRAME_CLASS, and FRAME_TYPE among
// the types the class has, MP's ArduPilot.Common.ValidList from AP_MotorsMatrix.cpp) and ConfigFrameType (before 3.5: FRAME
// alone, its six frames). The pictures are MP's (assets/frames, README.md there). Pure but for the pictures' URLs.
import classHeli from '../assets/frames/class-heli.png'
import classHexa from '../assets/frames/class-hexa.png'
import classOcta from '../assets/frames/class-octa.png'
import classOctaQuad from '../assets/frames/class-octaquad.png'
import classQuad from '../assets/frames/class-quad.png'
import classTri from '../assets/frames/class-tri.png'
import classY6 from '../assets/frames/class-y6.png'
import typeH from '../assets/frames/type-h.png'
import typePlus from '../assets/frames/type-plus.png'
import typeV from '../assets/frames/type-v.png'
import typeX from '../assets/frames/type-x.png'
import typeY6b from '../assets/frames/type-y6b.png'

/** A choice of a frame parameter: its value, its words (a message key) and MP's picture of it, if MP has one. */
export interface FrameChoice {
  /** The value the parameter takes. */
  value: number
  /** Its words: a message key. */
  labelKey: string
  /** The picture's URL. */
  image?: string
}

/** The frame classes MP offers (motor_frame_class), in its order. */
export const FRAME_CLASSES: readonly FrameChoice[] = [
  { value: 0, labelKey: 'setup.frame.class.undefined' },
  { value: 1, labelKey: 'setup.frame.class.quad', image: classQuad },
  { value: 2, labelKey: 'setup.frame.class.hexa', image: classHexa },
  { value: 3, labelKey: 'setup.frame.class.octa', image: classOcta },
  { value: 4, labelKey: 'setup.frame.class.octaQuad', image: classOctaQuad },
  { value: 5, labelKey: 'setup.frame.class.y6', image: classY6 },
  { value: 6, labelKey: 'setup.frame.class.heli', image: classHeli },
  { value: 7, labelKey: 'setup.frame.class.tri', image: classTri },
]

/** The frame types MP offers (motor_frame_type; FRAME before 3.5 takes the same numbers, MP's Frame enum). */
export const FRAME_TYPES: readonly FrameChoice[] = [
  { value: 0, labelKey: 'setup.frame.type.plus', image: typePlus },
  { value: 1, labelKey: 'setup.frame.type.x', image: typeX },
  { value: 2, labelKey: 'setup.frame.type.v', image: typeV },
  { value: 3, labelKey: 'setup.frame.type.h', image: typeH },
  { value: 10, labelKey: 'setup.frame.type.y6b', image: typeY6b },
  { value: 4, labelKey: 'setup.frame.type.vTail' },
]

/** The types each class has (MP's ValidList); a class missing here, or with none, has no type to choose. */
const VALID_TYPES: ReadonlyMap<number, readonly number[]> = new Map([
  [1, [0, 1, 2, 3, 4, 5]],
  [2, [0, 1]],
  [3, [0, 1, 2, 3]],
  [4, [0, 1, 2, 3]],
  [5, [10, 1]],
  [12, [0, 1]],
])

/**
 * The frame types a class has.
 *
 * @param frameClass the class (undefined: not known)
 * @returns the types' values (none: the class has no type, MP turns the types off)
 */
export function typesOfClass(frameClass: number | undefined): readonly number[] {
  return frameClass === undefined ? [] : VALID_TYPES.get(frameClass) ?? []
}

/**
 * The frame classes shown: MP's, and the vehicle's own when it is another (a DodecaHexa, say), by its number.
 *
 * @param current the vehicle's class (or the draft)
 * @returns the classes
 */
export function classChoices(current: number | undefined): FrameChoice[] {
  const known = current === undefined || FRAME_CLASSES.some(choice => choice.value === current)

  return known ? [...FRAME_CLASSES] : [...FRAME_CLASSES, { value: current, labelKey: 'setup.frame.class.other' }]
}
