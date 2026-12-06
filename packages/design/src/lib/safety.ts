// How long the safety confirmations take (from Drone Configurator's lib/app/safety.ts). One place for the constants, so that
// changing how long a button is held is a one-line change (and the change that does it can say why).
//
// The design has four ways to confirm, by how much is at stake, and never a typed word: a hold (HoldButton), a second press
// (SecondPress), a tick (TickUnlock), and, for a change that is read back, a plain confirmation.

/**
 * How long a hold button is held, in milliseconds: 1.0 to 1.2 s, and this is the upper end, a margin for a press that starts a
 * little late on a touch screen or a keyboard.
 */
export const HOLD_MS = 1200

/** How long after a confirmation appears it ignores presses, so a click meant for what was under it cannot confirm. */
export const IGNORE_MS = 400

/** How long a second-press button waits for its second press before it goes back (ms). */
export const SECOND_PRESS_MS = 5000
