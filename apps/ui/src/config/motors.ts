// The motor test's page: how many motors a frame has, their letters, and the user's word that the propellers are off.
import { type Ref, ref } from 'vue'
import { injectable } from '../injectable'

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
