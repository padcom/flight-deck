import { MemoryStream, chunks } from '@flight-deck/mavlink'
import { expect, it } from 'vitest'
import { Boot, Bootloader, bootCrc, flashCrc } from './bootloader'
import { SimBootloader } from './simbootloader'

const BOARD = { revision: 5, boardId: 140, boardRevision: 0, flashSize: 4096 }

/**
 * An uploader and the bootloader it talks to.
 *
 * @returns them
 */
function rig(): { boot: Bootloader, sim: SimBootloader, far: MemoryStream } {
  const [near, far] = MemoryStream.pair()

  return { boot: new Bootloader(near), sim: new SimBootloader(far, BOARD), far }
}

const IMAGE = Uint8Array.from({ length: 1000 }, (_, i) => i * 7)

it('keeps the CRC the bootloader does: zlib\'s, not inverted', () => {
  // The CRC-32 of "123456789" with both inversions is the well-known CBF43926.
  const text = [...'123456789'].map(c => c.charCodeAt(0))
  expect((~bootCrc(text, 0xFFFFFFFF) >>> 0).toString(16)).toBe('cbf43926')
  expect(flashCrc(Uint8Array.of(1, 2), 4)).toBe(bootCrc([1, 2, 0xFF, 0xFF]))
})

it('identifies, erases, writes, checks and starts a board', async () => {
  const { boot, sim } = rig()
  const progress: number[] = []
  await boot.sync(100)
  expect(await boot.identify()).toEqual(BOARD)
  await boot.erase()
  await boot.program(IMAGE, n => progress.push(n))
  await boot.verify(IMAGE, BOARD.flashSize)
  await boot.reboot()
  await expect.poll(() => sim.rebooted).toBe(true)
  expect(sim.flash.subarray(0, 1000)).toEqual(IMAGE)
  expect(sim.flash.subarray(1000).every(b => b === 0xFF)).toBe(true)
  expect(progress).toEqual([252, 504, 756, 1000])
})

it('finds an image that was not written as it is', async () => {
  const { boot, sim } = rig()
  sim.breakAt = 5
  await boot.erase()
  await boot.program(IMAGE, () => undefined)
  await expect(boot.verify(IMAGE, BOARD.flashSize)).rejects.toMatchObject({ fault: 'mismatch' })
})

it('says when a command is refused', async () => {
  const { boot, sim } = rig()
  sim.refuses.add(Boot.CHIP_ERASE)
  await expect(boot.erase()).rejects.toMatchObject({ fault: 'refused' })
})

it('says when nothing answers, something else does, or the port is gone', async () => {
  const [near, far] = MemoryStream.pair()
  const boot = new Bootloader(near)
  await expect(boot.sync(20)).rejects.toMatchObject({ fault: 'silent' })
  const garbled = boot.sync(100)
  await far.write(Uint8Array.of(0xFD, 9, 0))
  await expect(garbled).rejects.toMatchObject({ fault: 'garbled' })
  const closed = boot.sync(100)
  near.close()
  await expect(closed).rejects.toMatchObject({ fault: 'closed' })
})

it('asks again for a sign of life, and drops the answers that come late', async () => {
  // A bootloader just started on USB that holds back its first answer until it is asked again, then gives both.
  const [near, far] = MemoryStream.pair()
  const boot = new Bootloader(near)
  const asks: number[] = []
  void (async () => {
    for await (const bytes of chunks(far)) {
      asks.push(bytes[0]!)
      const answer = asks.length === 2 ? [Boot.INSYNC, Boot.OK, Boot.INSYNC, Boot.OK] : []
      await far.write(Uint8Array.from(bytes[0] === Boot.CHIP_ERASE ? [Boot.INSYNC, Boot.FAILED] : answer))
    }
  })()
  await boot.sync(1000)
  expect(asks).toEqual([Boot.GET_SYNC, Boot.GET_SYNC])
  // The late answer is not taken for the erase's.
  await expect(boot.erase()).rejects.toMatchObject({ fault: 'refused' })
})
