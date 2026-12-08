// The parameters a mission is rehearsed with: what ArduPilot's simulated vehicles need to fly at all, and of the real vehicle's
// those that say how it flies a mission. Its tuning, its sensors and its outputs are left out: the simulated vehicle has others.
import type { RehearsalKind, RehearsalSetup } from '@flight-deck/contract'

/** Parameters and their values. */
type Params = Readonly<Record<string, number>>

/** The sensors are calibrated, and neither a radio nor a ground station is missed. */
const ALL: Params = {
  COMPASS_OFS_X: 5, COMPASS_OFS_Y: 13, COMPASS_OFS_Z: -18, COMPASS_OFS2_X: 5, COMPASS_OFS2_Y: 13, COMPASS_OFS2_Z: -18,
  COMPASS_OFS3_X: 5, COMPASS_OFS3_Y: 13, COMPASS_OFS3_Z: -18,
  INS_ACCOFFS_X: 0.001, INS_ACCOFFS_Y: 0.001, INS_ACCOFFS_Z: 0.001, INS_ACCSCAL_X: 1.001, INS_ACCSCAL_Y: 1.001,
  INS_ACCSCAL_Z: 1.001, INS_ACC2OFFS_X: 0.001, INS_ACC2OFFS_Y: 0.001, INS_ACC2OFFS_Z: 0.001, INS_ACC2SCAL_X: 1.001,
  INS_ACC2SCAL_Y: 1.001, INS_ACC2SCAL_Z: 1.001,
  FS_GCS_ENABLE: 0, FS_LONG_ACTN: 0, FS_SHORT_ACTN: 3, FS_THR_ENABLE: 0, THR_FAILSAFE: 0, SIM_BATT_CAP_AH: 0,
}

/** A fixed wing's: how ArduPilot's own tests fly it. */
const PLANE: Params = {
  ARSPD_USE: 1, AIRSPEED_CRUISE: 22, AIRSPEED_MIN: 10, AIRSPEED_MAX: 30, TRIM_THROTTLE: 50, KFF_RDDRMIX: 0.5, ROLL_LIMIT_DEG: 65,
  PTCH_LIM_MIN_DEG: -20, PTCH_LIM_MAX_DEG: 25, RLL_RATE_D: 0.01743, RLL_RATE_FF: 0.237212, RLL_RATE_I: 0.25, RLL_RATE_P: 0.3,
  RLL2SRV_TCONST: 0.25, PTCH2SRV_TCONST: 0.25, SERVO3_MIN: 1000, SERVO3_MAX: 2000, RC3_MIN: 1000, RC3_MAX: 2000, RC3_TRIM: 1000,
}

/** What each kind needs. */
const KINDS: Readonly<Record<RehearsalKind, Params>> = {
  copter: { FRAME_CLASS: 1, FRAME_TYPE: 0, MOT_THST_EXPO: 0.65, MOT_THST_HOVER: 0.39, ATC_RAT_YAW_P: 0.3, ATC_RAT_YAW_I: 0.02 },
  plane: PLANE,
  quadplane: {
    Q_ENABLE: 1, Q_FRAME_CLASS: 1, Q_ASSIST_SPEED: 18, AIRSPEED_CRUISE: 25, AIRSPEED_MIN: 13, AIRSPEED_MAX: 35, ARSPD_USE: 1,
    SCHED_LOOP_RATE: 300, KFF_RDDRMIX: 0.5, ROLL_LIMIT_DEG: 65, PTCH_LIM_MAX_DEG: 30, PTCH_LIM_MIN_DEG: -30,
    RLL_RATE_P: 0.141009, RLL_RATE_I: 0.2125, PTCH_RATE_P: 0.309954, PTCH_RATE_I: 0.2125, SERVO3_MIN: 1000, SERVO3_MAX: 2000,
    Q_M_PWM_MIN: 1000, Q_M_PWM_MAX: 2000, Q_M_THST_EXPO: 0.65,
  },
  rover: {
    ATC_SPEED_P: 0.1, ATC_STR_RAT_FF: 0.75, CRUISE_SPEED: 5, CRUISE_THROTTLE: 30, WP_SPEED: 5, WP_RADIUS: 3, SERVO1_MIN: 1000,
    SERVO1_MAX: 2000, SERVO3_MIN: 1000, SERVO3_MAX: 2000, FS_ACTION: 0,
  },
  sub: {
    PSC_D_ACC_P: 0.2, PSC_D_ACC_I: 0.4, PSC_D_ACC_FF: 0.075, PSC_D_VEL_P: 8, PSC_D_POS_P: 3, PSC_D_JERK: 8, PSC_NE_POS_P: 2.5,
    PSC_NE_VEL_D: 0.8, PSC_NE_VEL_I: 0.5, PSC_NE_VEL_P: 5, PILOT_ACCEL_Z: 200, BARO_EXT_BUS: 1, RC3_TRIM: 1500,
    SIM_BARO_RND: 0.02,
  },
}

/** The model of each kind that the simulator is started with. */
export const MODELS: Readonly<Record<RehearsalKind, string>> = {
  copter: '+', plane: 'plane', quadplane: 'quadplane', rover: 'rover', sub: 'vectored',
}

/** The program of each kind. */
export const PROGRAMS: Readonly<Record<RehearsalKind, string>> = {
  copter: 'arducopter', plane: 'arduplane', quadplane: 'arduplane', rover: 'ardurover', sub: 'ardusub',
}

/** The parameters of the vehicle that are taken: speeds, turns, returning, landing, the fence, and what missions do. */
const TAKEN = new RegExp(`^(?:${[
  'WPNAV_(?:SPEED.*|ACCEL.*|RADIUS|RFND_USE|TER_MARGIN)',
  'WP_.*',
  'RTL_.*',
  'ALT_HOLD_RTL',
  'LAND_SPE.*|LAND_SPD.*|LAND_ALT_LOW.*',
  'FENCE_.*',
  'RALLY_.*',
  'MIS_.*',
  'AUTO_OPTIONS',
  'AIRSPEED_(?:CRUISE|MIN|MAX)',
  'TRIM_ARSPD_CM|ARSPD_FBW_(?:MIN|MAX)',
  'TECS_(?:CLMB_MAX|SINK_MIN|SINK_MAX|LAND_.*)',
  'TERRAIN_.*',
  'Q_WP_.*|Q_RTL_.*|Q_LAND_.*',
  'CRUISE_SPEED|TURN_RADIUS',
].join('|')})$`, 'u')

/**
 * The parameters a mission is rehearsed with, as a file of the simulator.
 *
 * @param setup the rehearsal
 * @returns the file's text
 */
export function rehearsalParams(setup: Pick<RehearsalSetup, 'kind' | 'params' | 'wind'>): string {
  const own = setup.params.filter(({ name }) => TAKEN.test(name)).map(({ name, value }) => [name, value] as const)
  const { from, speed } = setup.wind
  const all = { ...ALL, ...KINDS[setup.kind], ...Object.fromEntries(own), SIM_WIND_SPD: speed, SIM_WIND_DIR: from }

  return Object.entries(all).map(([name, value]) => `${name} ${value}\n`).join('')
}
