// The motor test's page: how many motors a frame has, their letters, and the user's word that the propellers are off.
import { type Ref, ref } from 'vue'
import { injectable } from '../injectable'
import LAYOUTS from './motorLayouts.json'

/** A motor of a frame. */
export interface LaidMotor {
  /** The output it is on. */
  motor: number
  /** Its place in the test's order, from 1. */
  order: number
  /** Which way it turns: CW, CCW, or ? when that is not known. */
  turn: string
  /** Where it is: how it rolls the vehicle (to the left is more), and how it pitches it (to the front is more). */
  roll: number
  /** How it pitches it. */
  pitch: number
}

/** The motors of each FRAME_CLASS (quad, hexa, octa, octaquad, Y6, tri with its servo, bi, dodeca-hexa, deca). */
const MOTORS: Readonly<Record<number, number>> = { 1: 4, 2: 6, 3: 8, 4: 8, 5: 6, 7: 4, 10: 2, 12: 12, 14: 10 }

/**
 * How many motors a frame has.
 *
 * @param frameClass FRAME_CLASS, if known
 * @returns how many (8 when it is not known)
 */
export function motorCount(frameClass: number | undefined): number {
  return MOTORS[frameClass ?? 0] ?? 8
}

/**
 * The motors of a frame, in the test's order (ArduPilot's own list of its frames).
 *
 * @param frameClass FRAME_CLASS, if known
 * @param type FRAME_TYPE, if known
 * @returns the motors (none when the frame is not in the list)
 */
export function layoutOf(frameClass: number | undefined, type: number | undefined): LaidMotor[] {
  const rows = (LAYOUTS as unknown as Record<string, [number, number, string, number, number][]>)[`${frameClass}.${type}`] ?? []

  return rows.map(([motor, order, turn, roll, pitch]) => ({ motor, order, turn, roll, pitch }))
}

/**
 * A motor's letter in the test's order.
 *
 * @param motor the motor, from 1
 * @returns the letter
 */
export function letterOf(motor: number): string {
  return String.fromCharCode(64 + motor)
}

/**
 * The user's word that the propellers are off: not given.
 *
 * @returns it
 */
const notGiven = (): Ref<boolean> => ref(false)

/** The user's word that the propellers are off: what makes and provides it, what injects it, and its key. */
export const [providePropsOff, usePropsOff, PROPS_OFF] = injectable('word about the propellers', notGiven, notGiven)
