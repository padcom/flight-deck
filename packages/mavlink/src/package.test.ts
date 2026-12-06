// The package's entry point exports what an application needs, dialects included.
import { expect, it } from 'vitest'
import { ArdupilotmegaSimState, Heartbeat, MavLinkProtocolV2, MavType, MissionItem, SimState, commonRegistry } from './index'

it('exports the library and every dialect, clashing names prefixed', () => {
  expect(new MavLinkProtocolV2().serialize(new Heartbeat(), 0)[0]).toBe(0xFD)
  expect(MavType.nameOf(MavType.QUADROTOR) ?? '?').toBe('QUADROTOR')
  expect(`${SimState.MSG_NAME} ${ArdupilotmegaSimState.MSG_NAME}`).toBe('SIM_STATE SIMSTATE')
  expect(commonRegistry.get(22)!.name).toBe('PARAM_VALUE')
  // `MissionItem` is the dialect's MISSION_ITEM message, as the name says (the mission client's `MissionEntry` is not
  // translated yet: its check comes with it).
  expect(MissionItem.MSG_NAME).toBe('MISSION_ITEM')
})
