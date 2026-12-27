// ArduPilot's guide to each Setup and Config page, for those who come from Mission Planner, which its guides show. The Full
// Parameter List and Flight Deck's own pages have none. docs/SETUP.md and the website list them too. Pure.
import { type Firmware, holds } from './pages'

/** The guides, by page id: paths on ArduPilot's site. */
export const GUIDES: Readonly<Record<string, string>> = {
  'setup.first-use': 'copter/docs/common-prearm-safety-checks',
  'setup.install-firmware': 'copter/docs/common-loading-firmware-onto-pixhawk',
  'setup.mandatory-hardware': 'copter/docs/configuring-hardware',
  'setup.heli-setup': 'copter/docs/traditional-helicopter-configuration',
  'setup.frame-type': 'copter/docs/frame-type-configuration',
  'setup.frame-type-legacy': 'copter/docs/frame-type-configuration',
  'setup.accel-calibration': 'copter/docs/common-accelerometer-calibration',
  'setup.compass': 'copter/docs/common-compass-calibration-in-mission-planner',
  'setup.compass-legacy': 'copter/docs/common-compass-calibration-in-mission-planner',
  'setup.radio-calibration': 'copter/docs/common-radio-control-calibration',
  'setup.servo-output': 'copter/docs/common-rcoutput-mapping',
  'setup.serial-ports': 'copter/docs/common-serial-options',
  'setup.flight-modes': 'copter/docs/flight-modes',
  'setup.channel-actions': 'copter/docs/common-auxiliary-functions',
  'setup.failsafe': 'copter/docs/failsafe-landing-page',
  'setup.initial-tune-parameters': 'copter/docs/setting-up-for-tuning',
  'setup.adsb': 'copter/docs/common-ads-b-receiver',
  'setup.optional-hardware': 'copter/docs/common-optional-hardware',
  'setup.rtk-gps-inject': 'copter/docs/common-rtk-correction',
  'setup.cubeid-update': 'copter/docs/common-remoteid',
  'setup.sik-radio': 'copter/docs/common-configuring-a-telemetry-radio-using-mission-planner',
  'setup.can-gps-order': 'copter/docs/common-canbus-setup-advanced',
  'setup.battery-monitor': 'copter/docs/common-power-module-configuration-in-mission-planner',
  'setup.battery-monitor-2': 'copter/docs/common-power-module-configuration-in-mission-planner',
  'setup.dronecan': 'copter/docs/common-uavcan-setup-advanced',
  'setup.compass-motor-calib': 'copter/docs/common-compass-setup-advanced',
  'setup.range-finder': 'copter/docs/common-rangefinder-landingpage',
  'setup.airspeed': 'plane/docs/airspeed',
  'setup.px4flow': 'copter/docs/common-px4flow-overview',
  'setup.optical-flow': 'copter/docs/common-optical-flow-sensor-setup',
  'setup.osd': 'copter/docs/common-osd-overview',
  'setup.camera-gimbal': 'copter/docs/common-cameras-and-gimbals',
  'setup.antenna-tracker': 'antennatracker/index',
  'setup.motor-test': 'copter/docs/connect-escs-and-motors',
  'setup.bluetooth-setup': 'copter/docs/common-mission-planner-bluetooth-connectivity',
  'setup.parachute': 'copter/docs/common-parachute',
  'setup.esp8266-setup': 'copter/docs/common-esp8266-telemetry',
  'setup.antenna-tracker-ui': 'copter/docs/common-antenna-tracking',
  'setup.fft-setup': 'copter/docs/common-imu-batchsampling',
  'setup.advanced': 'planner/docs/other-mission-planner-features',
  'config.geofence': 'copter/docs/common-geofencing-landing-page',
  'config.basic-tuning-copter': 'copter/docs/basic-tuning',
  'config.extended-tuning': 'copter/docs/tuning',
  'config.basic-tuning-plane': 'plane/docs/tuning-quickstart',
  'config.qp-extended-tuning': 'plane/docs/quadplane-vtol-tuning',
  'config.basic-tuning-rover': 'rover/docs/rover-tuning-steering-rate',
  'config.extended-tuning-tracker': 'antennatracker/index',
  'config.onboard-osd': 'copter/docs/common-osd-overview',
}

/** The guides that are other ones for a kind of vehicle. */
const OTHERS: Readonly<Record<string, Partial<Record<Firmware, string>>>> = {
  'setup.flight-modes': { plane: 'plane/docs/flight-modes', rover: 'rover/docs/rover-control-modes' },
  'setup.failsafe': { plane: 'plane/docs/apms-failsafe-function', rover: 'rover/docs/rover-failsafes' },
  'setup.motor-test': { rover: 'rover/docs/rover-motor-and-servo-configuration' },
}

/**
 * Where the guide to a page is.
 *
 * @param id the page
 * @param type the vehicle's MAV_TYPE
 * @returns its path; undefined when there is none
 */
function pathOf(id: string, type: number | null): string | undefined {
  const isOf = (kind: string): boolean => holds({ firmware: [kind as Firmware] }, { type, has: () => false })
  const other = Object.entries(OTHERS[id] ?? {}).find(([kind]) => isOf(kind))

  return other?.[1] ?? GUIDES[id]
}

/**
 * ArduPilot's guide to a page.
 *
 * @param id the page
 * @param type the vehicle's MAV_TYPE; none: no vehicle was heard
 * @returns its address; undefined when there is none
 */
export function guideOf(id = '', type: number | null = null): string | undefined {
  const path = pathOf(id, type)

  return path === undefined ? undefined : `https://ardupilot.org/${path}.html`
}
