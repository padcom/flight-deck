// The Setup and Config pages that Mission Planner builds in code rather than in its designer, each with its own screen here,
// by page id (specs/pages.json), the Full Parameter List among them. Any other page is a ConfigPage from its spec
// (specs/config), or says it is not here yet.
import { type Component, markRaw } from 'vue'
import AccelCalibrationPage from './AccelCalibrationPage.vue'
import AdvancedPage from './AdvancedPage.vue'
import BatteryPage from './BatteryPage.vue'
import BluetoothPage from './BluetoothPage.vue'
import CanPage from './CanPage.vue'
import ChannelActionsPage from './ChannelActionsPage.vue'
import CompassMotPage from './CompassMotPage.vue'
import CompassPage from './CompassPage.vue'
import CubeIdPage from './CubeIdPage.vue'
import EspPage from './EspPage.vue'
import CanGps from './CanGps.vue'
import ExtraPage from './ExtraPage.vue'
import FailsafePage from './FailsafePage.vue'
import FirmwarePage from './FirmwarePage.vue'
import FlowPage from './FlowPage.vue'
import FirstUsePage from './FirstUsePage.vue'
import FlightModesPage from './FlightModesPage.vue'
import FrameTypePage from './FrameTypePage.vue'
import FtpPage from './FtpPage.vue'
import GeofencePage from './GeofencePage.vue'
import FullParamsPage from './FullParamsPage.vue'
import HwIdPage from './HwIdPage.vue'
import InitialTunePage from './InitialTunePage.vue'
import MotorTestPage from './MotorTestPage.vue'
import OsdRates from './OsdRates.vue'
import OutputPick from './OutputPick.vue'
import OsdPage from './OsdPage.vue'
import ParamTable from './ParamTable.vue'
import ParamTablePage from './ParamTablePage.vue'
import PlannerPage from './PlannerPage.vue'
import RadioCalibrationPage from './RadioCalibrationPage.vue'
import RangeNow from './RangeNow.vue'
import RtkPage from './RtkPage.vue'
import ShortcutsPage from './ShortcutsPage.vue'
import ActionsPage from './ActionsPage.vue'
import SikPage from './SikPage.vue'
import TerminalPage from './TerminalPage.vue'
import TrackerPage from './TrackerPage.vue'
import TrackerServos from './TrackerServos.vue'
import TuningPage from './TuningPage.vue'
import UserParamsPage from './UserParamsPage.vue'

/** A page's own screen: the component, and the props it takes besides its title. */
export interface PageScreen {
  /** The component. */
  component: Component
  /** Its props, besides `title`. */
  props?: Record<string, unknown>
  /** Whether it is shown before the parameters are downloaded (it says itself how the download stands). */
  always?: boolean
}

/**
 * A page that is a form with something of its own over it.
 *
 * @param page the page
 * @param screen Mission Planner's name of it
 * @param extra what is over the form
 * @param extraProps its props
 * @returns the screen
 */
function formWith(page: string, screen: string, extra: Component, extraProps: Record<string, unknown> = {}): PageScreen {
  return { component: ExtraPage, props: { page, screen, extra: markRaw(extra), extraProps } }
}

/**
 * A page with the few parameters Mission Planner has there (lines.ts).
 *
 * @param page the page
 * @param screen Mission Planner's name of it
 * @returns the screen
 */
function linesOf(page: string, screen: string): PageScreen {
  return { component: ExtraPage, props: { page, screen } }
}

/** The pages with a screen of their own, by page id. */
const SCREENS: Readonly<Record<string, PageScreen>> = {
  'setup.first-use': { component: FirstUsePage },
  'setup.install-firmware': { component: FirmwarePage, always: true },
  'setup.flight-modes': { component: FlightModesPage },
  'setup.channel-actions': { component: ChannelActionsPage },
  'setup.frame-type': { component: FrameTypePage },
  'setup.frame-type-legacy': { component: FrameTypePage, props: { legacy: true } },
  // The calibrations: the accelerometer's and the compass's need no parameters (the vehicle runs them); the radio's writes
  // RCn_MIN, MAX and TRIM, so it waits for the download.
  'setup.accel-calibration': { component: AccelCalibrationPage, always: true },
  'setup.compass': { component: CompassPage, always: true },
  'setup.compass-legacy': { component: CompassPage, props: { legacy: true }, always: true },
  'setup.failsafe': { component: FailsafePage },
  'setup.radio-calibration': { component: RadioCalibrationPage },
  'setup.servo-output': { component: ParamTablePage, props: { table: 'servo' } },
  'setup.serial-ports': { component: ParamTablePage, props: { table: 'serial' } },
  'setup.initial-tune-parameters': { component: InitialTunePage },
  'setup.battery-monitor': { component: BatteryPage, props: { battery: 1 } },
  'setup.battery-monitor-2': { component: BatteryPage, props: { battery: 2 } },
  'setup.heli-setup': formWith('setup.heli-setup', 'ConfigTradHeli4', ParamTable, { name: 'servo' }),
  'setup.range-finder': formWith('setup.range-finder', 'ConfigHWRangeFinder', RangeNow),
  'setup.airspeed': linesOf('setup.airspeed', 'ConfigHWAirspeed'),
  'setup.optical-flow': linesOf('setup.optical-flow', 'ConfigHWOptFlow'),
  'setup.can-gps-order': formWith('setup.can-gps-order', 'ConfigGPSOrder', CanGps),
  'setup.osd': formWith('setup.osd', 'ConfigHWOSD', OsdRates),
  'setup.antenna-tracker': formWith('setup.antenna-tracker', 'ConfigAntennaTracker', TrackerServos),
  'setup.parachute': formWith('setup.parachute', 'ConfigHWParachute', OutputPick, { functions: { parachute: 27 } }),
  'setup.camera-gimbal': formWith('setup.camera-gimbal', 'ConfigMount', OutputPick, {
    functions: { tilt: 7, roll: 8, pan: 6, shutter: 10 },
  }),
  'setup.motor-test': { component: MotorTestPage },
  'setup.rtk-gps-inject': { component: RtkPage, always: true },
  'setup.compass-motor-calib': { component: CompassMotPage, always: true },
  'setup.bluetooth-setup': { component: BluetoothPage, always: true },
  'setup.terminal': { component: TerminalPage, always: true },
  'setup.antenna-tracker-ui': { component: TrackerPage, always: true },
  'setup.esp8266-setup': { component: EspPage, always: true },
  'setup.dronecan': { component: CanPage, always: true },
  'setup.cubeid-update': { component: CubeIdPage, always: true },
  'setup.px4flow': { component: FlowPage, always: true },
  'setup.sik-radio': { component: SikPage, always: true },
  'setup.advanced': { component: AdvancedPage, always: true },
  'setup.hw-id': { component: HwIdPage },
  'config.geofence': { component: GeofencePage },
  'config.mavftp': { component: FtpPage, always: true },
  'config.onboard-osd': { component: OsdPage },
  'config.basic-tuning-copter': { component: TuningPage, props: { basic: true } },
  'config.basic-tuning-plane': { component: TuningPage, props: { screen: 'ConfigArduplane' } },
  'config.basic-tuning-rover': { component: TuningPage, props: { screen: 'ConfigArdurover' } },
  'config.extended-tuning': { component: TuningPage },
  'config.qp-extended-tuning': { component: TuningPage },
  'config.user-params': { component: UserParamsPage },
  'config.planner': { component: PlannerPage, always: true },
  'config.shortcuts': { component: ShortcutsPage, always: true },
  'config.actions': { component: ActionsPage, always: true },
  'config.full-parameter-list': { component: FullParamsPage, always: true },
}

/**
 * A page's own screen.
 *
 * @param id the page
 * @returns its screen, or undefined for a page drawn from its spec (or not here yet)
 */
export function screenOf(id: string): PageScreen | undefined {
  return SCREENS[id]
}
