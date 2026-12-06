import { expect, it } from 'vitest'
import { REGISTRY as MINIMAL, Heartbeat, MavAutopilot, MavType } from './dialects/minimal'
import { REGISTRY as STANDARD } from './dialects/standard'
import { REGISTRY as COMMON, ParamValue, SysStatus } from './dialects/common'
import { REGISTRY as ARDUPILOTMEGA } from './dialects/ardupilotmega'
import { MSG_ID_MAGIC_NUMBER } from './dialects/magic-numbers'
import { Registry } from './data'

it('round-trips a HEARTBEAT', () => {
  const h = new Heartbeat()
  h.type = MavType.QUADROTOR
  h.autopilot = MavAutopilot.ARDUPILOTMEGA
  h.customMode = 4_000_000_000
  h.mavlinkVersion = 3
  const payload = new Uint8Array(Heartbeat.PAYLOAD_LENGTH)
  h.encode(payload, 0)
  const back = Heartbeat.decode(payload)
  expect(back.type).toBe(MavType.QUADROTOR)
  expect(back.autopilot).toBe(MavAutopilot.ARDUPILOTMEGA)
  expect(back.customMode).toBe(4_000_000_000)
  expect(back.mavlinkVersion).toBe(3)
  expect(back.info().name).toBe('HEARTBEAT')
})

it('names enum values, and knows when it can\'t', () => {
  expect(MavType.nameOf(2) ?? '?').toBe('QUADROTOR')
  expect(MavType.nameOf(99_999)).toBeNull()
})

it('has the CRC-extra table', () => {
  expect(MSG_ID_MAGIC_NUMBER.get(0) ?? -1).toBe(50)
})

it('merge into a registry', () => {
  const r = new Registry([MINIMAL, STANDARD, COMMON, ARDUPILOTMEGA])
  expect(r.get(0)!.name).toBe('HEARTBEAT')
  expect(r.get(22)!.name).toBe('PARAM_VALUE')
  expect(r.magic(1) ?? -1).toBe(SysStatus.MAGIC_NUMBER)
  // SYS_STATUS: 31 base bytes, 12 more in extensions.
  expect(`${SysStatus.INFO.basePayloadLength}/${SysStatus.INFO.payloadLength}`).toBe('31/43')
  expect(r.get(424_242)).toBeNull()
})

it('round-trip PARAM_VALUE with its char[16] id', () => {
  const p = new ParamValue()
  p.paramId = 'ARMING_CHECK'
  p.paramValue = 1
  p.paramCount = 900
  const payload = new Uint8Array(ParamValue.PAYLOAD_LENGTH)
  p.encode(payload, 0)
  const back = ParamValue.decode(payload)
  expect(back.paramId).toBe('ARMING_CHECK')
  expect(back.paramValue).toBe(1)
  expect(back.paramCount).toBe(900)
})
