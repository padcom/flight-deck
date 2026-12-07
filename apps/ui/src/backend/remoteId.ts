// The vehicle's Remote ID as the UI has it: what is to be sent (kept in this window's storage), and how it is.
import type { ControlOutcome, RemoteIdSetup, RemoteIdState, ToolPort } from '@flight-deck/contract'
import { type Ref, type ShallowRef, shallowRef } from 'vue'
import { type SettingReader, persisted } from '../settings'
import type { ToolClient } from './toolStores'

/** What is to be sent, as it is typed. */
export interface RemoteIdForm extends Omit<RemoteIdSetup, 'operator'> {
  /** Whether the operator's place is a GPS's, or typed. */
  from: 'gps' | 'fixed'
  /** The GPS's port. */
  gps: ToolPort
  /** The place typed (the height in metres above the ellipsoid). */
  lat: number
  /**
   *
   */
  lon: number
  /**
   *
   */
  alt: number
}

/** The Remote ID. */
export interface RemoteIdStore {
  /** What is to be sent. */
  form: Ref<RemoteIdForm>
  /** How it is. */
  state: ShallowRef<RemoteIdState>
  /** Begins to send it. */
  start(): Promise<ControlOutcome>
  /** Sends it no more. */
  stop(): Promise<ControlOutcome>
  /** Declares an emergency, or takes that back. */
  declare(on: boolean): Promise<ControlOutcome>
}

/** What is to be sent at first. */
export const REMOTE_ID_FORM: RemoteIdForm = {
  idType: 1, id: '', uaType: 2, operatorId: '', description: '', euCategory: 0, euClass: 0,
  from: 'gps', gps: { path: '', baud: 9600 }, lat: 0, lon: 0, alt: 0,
}

/**
 * Reads what was to be sent.
 *
 * @param raw the stored value
 * @returns the form, or undefined when it is not one
 */
const readForm: SettingReader<RemoteIdForm> = raw => {
  const form = { ...REMOTE_ID_FORM, ...Object(raw) as Partial<RemoteIdForm> }
  const sound = Object.entries(REMOTE_ID_FORM).every(([name, value]) => typeof form[name as keyof RemoteIdForm] === typeof value)

  return sound && form.gps !== null ? form : undefined
}

/**
 * Where a form says the operator is.
 *
 * @param form the form
 * @returns where, or null when that is missing
 */
function operatorOf(form: RemoteIdForm): RemoteIdSetup['operator'] | null {
  const { gps, lat, lon, alt } = form
  if (form.from === 'gps') {
    return gps.path === '' ? null : { kind: 'gps', ...gps }
  }

  return Math.hypot(lat, lon) === 0 ? null : { kind: 'fixed', lat, lon, alt }
}

/**
 * What a form says is to be sent.
 *
 * @param form the form
 * @returns it, or null when something is missing
 */
export function remoteIdSetup(form: RemoteIdForm): RemoteIdSetup | null {
  const { idType, id, uaType, operatorId, description, euCategory, euClass } = form
  const operator = operatorOf(form)

  return id !== '' && operator !== null ? { idType, id, uaType, operatorId, description, euCategory, euClass, operator } : null
}

/**
 * The Remote ID over a backend client.
 *
 * @param client the client
 * @param offs takes what stops following it
 * @returns the store
 */
export function createRemoteIdStore(client: ToolClient, offs: (() => void)[]): RemoteIdStore {
  const form = persisted(localStorage, 'flight-deck:remote-id', REMOTE_ID_FORM, readForm)
  const state = shallowRef<RemoteIdState>({ on: false, place: null, arm: null, emergency: false })
  offs.push(client.on('remoteId.state', now => {
    state.value = now
  }))

  return {
    form, state,
    start: () => client.request('remoteId.start', remoteIdSetup(form.value)!),
    stop: () => client.request('remoteId.stop'),
    declare: on => client.request('remoteId.emergency', { on }),
  }
}
