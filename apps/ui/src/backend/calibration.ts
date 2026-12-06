// The calibrations as the UI sees them: the accelerometer's and the compass's as the backend runs them on the vehicle (their
// state from `cal.accel.state` and `cal.compass.state`, then their events), the requests that drive them and the reboot, and
// the radio calibration, which is the UI's own (config/radioCal.ts: the extremes of the RC channels the vehicle reports while
// the user moves the sticks, then their trims).
import type { AccelCalState, CompassCalState, ControlOutcome, VehicleState } from '@flight-deck/contract'
import { type InjectionKey, type Ref, type ShallowRef, inject, shallowRef, watch } from 'vue'
import { RADIO_IDLE, type RadioCal, centred, recorded, startRadio, stopRecording } from '../config/radioCal'
import type { BackendClient } from './client'

/** No accelerometer calibration. */
export const ACCEL_IDLE: AccelCalState = { phase: 'idle', position: null, done: [] }

/** No compass calibration. */
export const COMPASS_IDLE: CompassCalState = { phase: 'idle', compasses: [] }

/** The calibrations, for the screens and the commands. */
export interface CalibrationStore {
  /** The accelerometer calibration. */
  accel: ShallowRef<AccelCalState>
  /** The compass calibration. */
  compass: ShallowRef<CompassCalState>
  /** The radio calibration. */
  radio: ShallowRef<RadioCal>
  /** Starts the full accelerometer calibration. */
  startAccel(): Promise<ControlOutcome>
  /** Says the vehicle is placed as it asked. */
  nextAccel(): Promise<ControlOutcome>
  /** Stops following the accelerometer calibration. */
  cancelAccel(): Promise<ControlOutcome>
  /** Calibrates the level. */
  level(): Promise<ControlOutcome>
  /** The simple accelerometer calibration. */
  simpleAccel(): Promise<ControlOutcome>
  /** Starts the compass calibration. */
  startCompass(): Promise<ControlOutcome>
  /** Keeps the compass calibration's result. */
  acceptCompass(): Promise<ControlOutcome>
  /** Stops the compass calibration. */
  cancelCompass(): Promise<ControlOutcome>
  /** Reboots the vehicle. */
  reboot(): Promise<ControlOutcome>
  /** Starts recording the radio's extremes. */
  startRadio(): void
  /** Goes on: from the extremes to the trims, from the trims to the review. */
  nextRadio(): void
  /** Ends the radio calibration (after its review, `saved` says it was written). */
  endRadio(saved: boolean): void
  /** Stops following the backend. */
  dispose(): void
}

/**
 * The radio calibration's next step.
 *
 * @param cal where it is
 * @param channels the pulses now
 * @returns where it goes
 */
function radioStep(cal: RadioCal, channels: readonly number[]): RadioCal {
  if (cal.phase === 'recording') {
    return stopRecording(cal)
  }

  return cal.phase === 'centring' ? centred(cal, channels) : cal
}

/** The store's requests to the backend. */
type Requests = Pick<CalibrationStore, 'startAccel' | 'nextAccel' | 'cancelAccel' | 'level' | 'simpleAccel' | 'startCompass'
  | 'acceptCompass' | 'cancelCompass' | 'reboot'>

/**
 * The store's requests to the backend.
 *
 * @param client the backend client
 * @returns them
 */
function requests(client: BackendClient): Requests {
  return {
    startAccel: () => client.request('cal.accel.start'),
    nextAccel: () => client.request('cal.accel.next'),
    cancelAccel: () => client.request('cal.accel.cancel'),
    level: () => client.request('cal.accel.level'),
    simpleAccel: () => client.request('cal.accel.simple'),
    startCompass: () => client.request('cal.compass.start'),
    acceptCompass: () => client.request('cal.compass.accept'),
    cancelCompass: () => client.request('cal.compass.cancel'),
    reboot: () => client.request('vehicle.reboot'),
  }
}

/**
 * The radio calibration's actions.
 *
 * @param radio its state
 * @param channels the pulses of the RC channels now
 * @returns them
 */
function radioActions(
  radio: Ref<RadioCal>,
  channels: () => number[],
): Pick<CalibrationStore, 'startRadio' | 'nextRadio' | 'endRadio'> {
  return {
    startRadio: () => {
      radio.value = recorded(startRadio(), channels())
    },
    nextRadio: () => {
      radio.value = radioStep(radio.value, channels())
    },
    endRadio: saved => {
      radio.value = saved ? { ...radio.value, phase: 'saved' } : RADIO_IDLE
    },
  }
}

/**
 * Fills the refs with where the calibrations are now (the UI may start while one runs).
 *
 * @param client the backend client
 * @param accel the accelerometer calibration
 * @param compass the compass calibration
 */
async function catchUp(client: BackendClient, accel: Ref<AccelCalState>, compass: Ref<CompassCalState>): Promise<void> {
  const [a, c] = await Promise.all([client.request('cal.accel.state'), client.request('cal.compass.state')])
  accel.value = a
  compass.value = c
}

/**
 * The store over a backend client: it asks for where the calibrations are now, then follows their events; the radio
 * calibration follows the vehicle's RC channels.
 *
 * @param client the backend client
 * @param vehicle what is known of the vehicle
 * @returns the store
 */
export function createCalibrationStore(client: BackendClient, vehicle: Ref<VehicleState>): CalibrationStore {
  const accel = shallowRef(ACCEL_IDLE)
  const compass = shallowRef(COMPASS_IDLE)
  const radio = shallowRef(RADIO_IDLE)
  const channels = (): number[] => vehicle.value.rc?.channels ?? []
  const off = [
    client.on('cal.accel', s => {
      accel.value = s
    }),
    client.on('cal.compass', s => {
      compass.value = s
    }),
    watch(() => vehicle.value.rc, () => {
      radio.value = recorded(radio.value, channels())
    }),
  ]
  void catchUp(client, accel, compass)

  return {
    accel, compass, radio, ...requests(client), ...radioActions(radio, channels), dispose: () => off.forEach(f => f()),
  }
}

/** Where the store is provided. */
export const CALIBRATION: InjectionKey<CalibrationStore> = Symbol('calibration')

/**
 * The calibration store the app provided.
 *
 * @returns the store
 */
export function useCalibration(): CalibrationStore {
  const store = inject(CALIBRATION)
  if (store === undefined) {
    throw new Error('No calibration store was provided')
  }

  return store
}
