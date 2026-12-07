// The Setup and Config pages that Mission Planner builds in code rather than in its designer, each with its own screen here,
// by page id (specs/pages.json), the Full Parameter List among them. Any other page is a ConfigPage from its spec
// (specs/config), or says it is not here yet.
import type { Component } from 'vue'
import AccelCalibrationPage from './AccelCalibrationPage.vue'
import AdvancedPage from './AdvancedPage.vue'
import BatteryPage from './BatteryPage.vue'
import BluetoothPage from './BluetoothPage.vue'
import CanPage from './CanPage.vue'
import CompassMotPage from './CompassMotPage.vue'
import CompassPage from './CompassPage.vue'
import CubeIdPage from './CubeIdPage.vue'
import EspPage from './EspPage.vue'
import FirmwarePage from './FirmwarePage.vue'
import FlowPage from './FlowPage.vue'
import FlightModesPage from './FlightModesPage.vue'
import FrameTypePage from './FrameTypePage.vue'
import FtpPage from './FtpPage.vue'
import FullParamsPage from './FullParamsPage.vue'
import HwIdPage from './HwIdPage.vue'
import InitialTunePage from './InitialTunePage.vue'
import JoystickPage from './JoystickPage.vue'
import MotorTestPage from './MotorTestPage.vue'
import OsdPage from './OsdPage.vue'
import ParamTablePage from './ParamTablePage.vue'
import PlannerPage from './PlannerPage.vue'
import RadioCalibrationPage from './RadioCalibrationPage.vue'
import RtkPage from './RtkPage.vue'
import ScriptingPage from './ScriptingPage.vue'
import SikPage from './SikPage.vue'
import TerminalPage from './TerminalPage.vue'
import TrackerPage from './TrackerPage.vue'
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

/** The pages with a screen of their own, by page id. */
const SCREENS: Readonly<Record<string, PageScreen>> = {
  'setup.install-firmware': { component: FirmwarePage, always: true },
  'setup.install-firmware-legacy': { component: FirmwarePage, always: true },
  'setup.flight-modes': { component: FlightModesPage },
  'setup.frame-type': { component: FrameTypePage },
  'setup.frame-type-legacy': { component: FrameTypePage, props: { legacy: true } },
  // The calibrations: the accelerometer's and the compass's need no parameters (the vehicle runs them); the radio's writes
  // RCn_MIN, MAX and TRIM, so it waits for the download.
  'setup.accel-calibration': { component: AccelCalibrationPage, always: true },
  'setup.compass': { component: CompassPage, always: true },
  'setup.compass-legacy': { component: CompassPage, props: { legacy: true }, always: true },
  'setup.radio-calibration': { component: RadioCalibrationPage },
  'setup.servo-output': { component: ParamTablePage, props: { table: 'servo' } },
  'setup.serial-ports': { component: ParamTablePage, props: { table: 'serial' } },
  'setup.initial-tune-parameters': { component: InitialTunePage },
  'setup.battery-monitor': { component: BatteryPage, props: { battery: 1 } },
  'setup.battery-monitor-2': { component: BatteryPage, props: { battery: 2 } },
  'setup.motor-test': { component: MotorTestPage },
  'setup.rtk-gps-inject': { component: RtkPage, always: true },
  'setup.compass-motor-calib': { component: CompassMotPage, always: true },
  'setup.bluetooth-setup': { component: BluetoothPage, always: true },
  'setup.terminal': { component: TerminalPage, always: true },
  'setup.joystick': { component: JoystickPage, always: true },
  'setup.antenna-tracker-ui': { component: TrackerPage, always: true },
  'setup.esp8266-setup': { component: EspPage, always: true },
  'setup.dronecan': { component: CanPage, always: true },
  'setup.cubeid-update': { component: CubeIdPage, always: true },
  'setup.px4flow': { component: FlowPage, always: true },
  'setup.script-repl': { component: ScriptingPage, always: true },
  'setup.sik-radio': { component: SikPage, always: true },
  'setup.advanced': { component: AdvancedPage, always: true },
  'setup.hw-id': { component: HwIdPage },
  'config.mavftp': { component: FtpPage, always: true },
  'config.onboard-osd': { component: OsdPage },
  'config.user-params': { component: UserParamsPage },
  'config.planner': { component: PlannerPage, always: true },
  'config.full-parameter-list': { component: FullParamsPage, always: true },
  // Mission Planner's Standard and Advanced Params are its friendly views of the same list: here the list in the Standard
  // view (the parameters the metadata does not mark advanced), and in the Full view.
  'config.standard-params': { component: FullParamsPage, props: { view: 'standard' } },
  'config.advanced-params': { component: FullParamsPage, props: { view: 'full' } },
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
