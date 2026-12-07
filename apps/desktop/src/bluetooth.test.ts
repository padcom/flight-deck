// The choice of a Bluetooth device.
import { expect, it, vi } from 'vitest'
import { DeviceChoice } from './bluetooth'

it('answers with what the page chose, once', () => {
  const [tell, answer] = [vi.fn(), vi.fn()]
  const choice = new DeviceChoice(tell)
  choice.choose('x')
  choice.found([{ deviceId: 'a', deviceName: 'Radio' }], answer)
  expect(tell).toHaveBeenCalledWith([{ id: 'a', name: 'Radio' }])
  choice.choose(7)
  choice.choose('a')
  choice.choose('a')
  expect(answer.mock.calls).toEqual([['a']])
})
