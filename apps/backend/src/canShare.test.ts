import { MemoryStream } from '@flight-deck/mavlink'
import { expect, it, vi } from 'vitest'
import { CanShare } from './canShare'
import type { Frame } from './dronecan'
import { slcanLine } from './slcan'

it('gives what is said on the bus to other programs, and theirs to the bus', async () => {
  const [near, far] = MemoryStream.pair()
  const sent: Frame[] = []
  const share = new CanShare(near, frame => sent.push(frame))
  const frame = { id: 0x1401552A, data: Uint8Array.of(1, 0xAB) }
  await share.hear(frame)
  expect(new TextDecoder().decode((await far.read())!)).toBe(slcanLine(frame))
  await far.write(new TextEncoder().encode(`O\r${slcanLine(frame)}`))
  await vi.waitFor(() => expect(sent).toEqual([frame]))
  expect(new TextDecoder().decode((await far.read())!)).toBe('\r\r')
  share.close()
  await expect(share.hear(frame)).resolves.toBeUndefined()
})
