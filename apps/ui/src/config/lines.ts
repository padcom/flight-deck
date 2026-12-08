// The few parameters Mission Planner has on the pages of the optional hardware, by page. Pure.

/** A parameter of a page. */
export interface Line {
  /** The names it may have, the newest first. */
  names: readonly string[]
  /** The values of one that is a check box, ticked and not. */
  values?: { on: number, off: number }
}

/** On and off. */
const CHECK = { on: 1, off: 0 }

/**
 * Parameters.
 *
 * @param names their names
 * @returns the lines
 */
const plain = (...names: string[]): Line[] => names.map(name => ({ names: [name] }))

/** The parameters, by page. */
export const LINES: Readonly<Record<string, readonly Line[]>> = {
  'setup.range-finder': [{ names: ['RNGFND1_TYPE', 'RNGFND_TYPE'] }],
  'setup.airspeed': [
    { names: ['ARSPD_ENABLE'], values: CHECK }, ...plain('ARSPD_USE', 'ARSPD_PIN'), { names: ['ARSPD_TYPE', 'ARSPD1_TYPE'] },
  ],
  'setup.optical-flow': plain(
    'FLOW_TYPE', 'FLOW_ORIENT_YAW', 'FLOW_FXSCALER', 'FLOW_FYSCALER', 'FLOW_POS_X', 'FLOW_POS_Y', 'FLOW_POS_Z', 'FLOW_HGT_OVR',
  ),
  'setup.parachute': [
    { names: ['CHUTE_ENABLED'], values: CHECK }, ...plain('CHUTE_TYPE', 'CHUTE_SERVO_OFF', 'CHUTE_SERVO_ON', 'CHUTE_ALT_MIN'),
  ],
  'setup.can-gps-order': [],
  'setup.osd': [],
}
