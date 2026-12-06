// The connected vehicle as a parameter file names it.
import { expect, it } from 'vitest'
import { heard } from '../commands/testing'
import { vehicleInfoOf } from './vehicleInfo'

it('names a connected copter by MAVLink\'s names, an unknown kind by its number, and nothing without a vehicle', () => {
  const link = { kind: 'connected', target: { kind: 'sim' }, system: 7 } as const
  expect(vehicleInfoOf(link, heard(false))).toEqual({ sysid: 7, compid: 1, type: 'QUADROTOR', autopilot: 'ARDUPILOTMEGA' })
  const odd = heard(false)
  expect(vehicleInfoOf(link, { ...odd, heartbeat: { ...odd.heartbeat!, type: 99 } })?.type).toBe('MAV_TYPE_99')
  expect(vehicleInfoOf({ kind: 'disconnected' }, heard(false))).toBeUndefined()
})
