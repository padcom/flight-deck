import type { Component, ComponentParams } from '@flight-deck/contract'
import {
  Heartbeat, MavLinkConnection, MavLinkProtocolV2, MavType, MemoryStream, ParamRequestList, ParamSet, ParamValue,
} from '@flight-deck/mavlink'
import { expect, it, vi } from 'vitest'
import { Components } from './components'

it('reads and sets the parameters of a gimbal', async () => {
  const [near, far] = MemoryStream.pair()
  const [conn, gimbal] = [new MavLinkConnection(near), new MavLinkConnection(far, { protocol: new MavLinkProtocolV2(1, 154) })]
  const values = [1, 2]
  const say = (paramIndex: number): void => void gimbal.send(Object.assign(new ParamValue(), {
    paramId: `P${paramIndex}`, paramValue: values[paramIndex], paramType: 9, paramCount: 2, paramIndex,
  }))
  gimbal.on(({ message: m }) => {
    if (m instanceof ParamRequestList) {
      values.forEach((_, i) => say(i))
    } else if (m instanceof ParamSet) {
      const index = Number(m.paramId[1])
      values[index] = m.paramValue
      say(index)
    }
  })
  void conn.run()
  void gimbal.run()
  const [lists, read]: [Component[][], ComponentParams[]] = [[], []]
  const components = new Components({ connection: () => ({ conn, target: { system: 1, component: 1 } }) as never }, {
    list: now => lists.push(now), params: now => read.push(now),
  }, 5)
  expect(components.start(154)).toMatchObject({ ok: false })
  await vi.waitFor(() => expect(lists).toEqual([[]]))
  await gimbal.send(Object.assign(new Heartbeat(), { type: MavType.GIMBAL }))
  await vi.waitFor(() => expect(lists.at(-1)).toMatchObject([{ id: 154, name: 'GIMBAL' }]))
  expect(components.start(154)).toEqual({ ok: true })
  await vi.waitFor(() => expect(read.at(-1)!.state.kind).toBe('ready'), 20_000)
  expect(read.at(-1)!.params.map(({ name, value }) => [name, value])).toEqual([['P0', 1], ['P1', 2]])
  expect(await components.set('P1', 5)).toEqual({ ok: true, value: 5 })
  expect(read.at(-1)!.params[1]!.value).toBe(5)
}, 30_000)
