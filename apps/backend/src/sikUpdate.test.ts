// A SiK radio's firmware, against a simulated bootloader.
import type { SikUpdateState } from '@flight-deck/contract'
import { MemoryStream, chunks } from '@flight-deck/mavlink'
import { expect, it, vi } from 'vitest'
import { unknownState } from './firmware.testdata'
import { readHex } from '@flight-deck/dfu'
import { SikUpdater } from './sikUpdate'

const WAITS = { talk: { guard: 2, quiet: 5, remoteQuiet: 5, limit: 10 }, boot: { answer: 25, erase: 50 } }
const HEX = ':10040000000102030405060708090A0B0C0D0E0F74\n:00000001FF\n'

/** A simulated radio: its flash, and whether its bootloader runs. */
interface Radio { flash: Map<number, number>, boot: boolean, id: number, at: number, erased: boolean }

/** What the bootloader does at each command, and what it answers before its sync. */
const ACTS: Readonly<Record<number, (radio: Radio, bytes: number[]) => number[]>> = {
  0x21: () => [],
  0x22: radio => [radio.id, 0x43],
  0x23: radio => {
    radio.erased = true
    radio.flash.clear()

    return []
  },
  0x24: (radio, [, low, high]) => {
    radio.at = low! + high! * 256

    return []
  },
  0x27: (radio, bytes) => {
    bytes.slice(2, 2 + bytes[1]!).forEach(byte => radio.flash.set(radio.at++, byte))

    return []
  },
  0x28: (radio, bytes) => Array.from({ length: bytes[1]! }, () => radio.flash.get(radio.at++) ?? 0xFF),
}

/**
 * What a radio answers.
 *
 * @param radio the radio
 * @param bytes what it is told
 * @returns the answer
 */
function answer(radio: Radio, bytes: Uint8Array): Uint8Array {
  const text = new TextDecoder('latin1').decode(bytes)
  const { [bytes[0]!]: act = () => [] } = ACTS
  if (radio.boot) {
    return Uint8Array.from([...act(radio, [...bytes]), 0x12, 0x10])
  }
  radio.boot = text.startsWith('AT&UPDATE')

  return new TextEncoder().encode(text.startsWith('ATI') ? 'SiK 2.2 on HM-TRP\r\n' : '')
}

/**
 * A radio and its update.
 *
 * @param how what is special about the radio
 * @param armed whether the vehicle is armed
 * @returns the update, the radio, and what was told of it
 */
function rig(how: Partial<Radio> = {}, armed = false) {
  const radio: Radio = { flash: new Map([[0, 1]]), boot: false, id: 0x4E, at: 0, erased: false, ...how }
  const told: SikUpdateState[] = []
  const serve = async (end: MemoryStream): Promise<void> => {
    for await (const bytes of chunks(end)) {
      await end.write(answer(radio, bytes))
    }
  }
  const open = vi.fn(() => {
    const [stream, end] = MemoryStream.pair()
    void serve(end)

    return Promise.resolve({ ok: true as const, stream, release: () => stream.close() })
  })
  const fetch = vi.fn(() => Promise.resolve(new Response(HEX)))
  const parts = {
    ports: { open }, vehicle: () => unknownState(armed), tell: (s: SikUpdateState) => told.push(s), fetch, waits: WAITS,
  }

  return { updater: new SikUpdater(parts), radio, told, open, fetch }
}

it('gives a radio ArduPilot\'s firmware for it, and reads it back', async () => {
  const { updater, radio, told, fetch, open } = rig()
  expect(updater.start({ path: 'A', baud: 57_600 })).toEqual({ ok: true })
  expect(updater.start({ path: 'A', baud: 57_600 })).toMatchObject({ ok: false })
  await vi.waitFor(() => expect(told.at(-1)).toEqual({ phase: 'done', done: 1 }))
  expect(fetch).toHaveBeenCalledWith('https://firmware.ardupilot.org/SiK/stable/radio~hm_trp.ihx', expect.anything())
  expect([...radio.flash]).toEqual(Array.from({ length: 16 }, (_, i) => [0x400 + i, i]))
  expect(open.mock.calls.length).toBe(3)
})

it('takes a firmware of a file for a radio that waits for one', async () => {
  const { updater, radio, fetch } = rig({ boot: true })
  expect(await updater.update({ path: 'A', baud: 57_600, image: new TextEncoder().encode(HEX) })).toEqual({ ok: true })
  expect(fetch).not.toHaveBeenCalled()
  expect(radio.flash.size).toBe(16)
})

it('erases nothing of a radio it has no firmware for, or while armed, or with a broken file', async () => {
  const other = rig({ boot: true, id: 0x83 })
  expect(await other.updater.update({ path: 'A', baud: 57_600 })).toMatchObject({ reasonKey: 'sik.reason.board' })
  const broken = rig({ boot: true })
  const image = new TextEncoder().encode(HEX.slice(0, 40))
  expect(await broken.updater.update({ path: 'A', baud: 57_600, image })).toMatchObject({ reasonKey: 'sik.reason.update' })
  expect([other.radio.erased, broken.radio.erased]).toEqual([false, false])
  expect(rig({}, true).updater.start({ path: 'A', baud: 57_600 })).toMatchObject({ reasonKey: 'sik.reason.armed' })
})

it('reads Intel HEX, in banks, and refuses what is none', () => {
  expect(readHex(':020000040001F9\n:0100000007F8\n:00000001FF')).toEqual([{ at: 65_536, data: Uint8Array.of(7) }])
  expect(() => readHex(':0100000007F9\n:00000001FF')).toThrow('Intel HEX')
  expect(() => readHex(':0100000007F8')).toThrow('not all of it')
})
