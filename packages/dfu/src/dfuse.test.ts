// Writing a simulated STM32 in its ROM's bootloader.
import { expect, it } from 'vitest'
import { type DfuChip, type DfuPhase, sectorsOf, wordsOf, writeDfu } from './dfuse'
import { readHex } from './ihex'

const LAYOUT = '@Internal Flash  /0x08000000/02*001Kg,01*004Ka,01*004Kg'
const START = 0x08000000

/** A simulated chip: flash that is erased sector by sector, written only where it is erased. */
class Chip implements DfuChip {
  flash = new Uint8Array(10_240).fill(0xAA)
  started = false
  layout = LAYOUT
  chunk = 1024
  fault = 0
  private pointer = START
  private state = 10
  private status = 0

  wire = {
    send: (request: number, value: number, data: Uint8Array) => Promise.resolve(this.take(request, value, data)),
    ask: (request: number, value: number, length: number) => Promise.resolve(this.answer(request, value, length)),
  }

  /**
   * Takes a request.
   *
   * @param request the request
   * @param value its number
   * @param data its bytes
   */
  private take(request: number, value: number, data: Uint8Array): void {
    const [state, status] = request === 1 ? [3, this.fault] : [2, 0]
    Object.assign(this, { state, status })

    if (request !== 1) {
      return
    }
    if (value === 0) {
      this.command(data)
    } else {
      const at = this.pointer - START + (value - 2) * this.chunk
      data.forEach((byte, i) => {
        this.flash[at + i]! &= byte
      })
    }
  }

  /**
   * Does a command.
   *
   * @param data its bytes
   */
  private command(data: Uint8Array): void {
    if (data.length === 0) {
      this.started = true

      return
    }
    const at = new DataView(data.buffer, data.byteOffset).getUint32(1, true)
    if (data[0] === 0x21) {
      this.pointer = at
    } else {
      this.flash.fill(0xFF, at - START, at - START + sectorsOf(LAYOUT).find(s => s.at === at)!.size)
    }
  }

  /**
   * Answers a request.
   *
   * @param request the request
   * @param value its number
   * @param length how many bytes are wanted
   * @returns the bytes
   */
  private answer(request: number, value: number, length: number): Uint8Array {
    if (request === 2) {
      expect([2, 9]).toContain(this.state)
      this.state = 9
      const at = this.pointer - START + (value - 2) * this.chunk

      return this.flash.slice(at, at + length)
    }
    this.state = { 3: 4, 4: 5 }[this.state] ?? this.state

    return Uint8Array.of(this.status, 1, 0, 0, this.state, 0)
  }
}

const sleep = (): Promise<void> => Promise.resolve()

it('reads a flash\'s sectors, those that may be written', () => {
  expect(sectorsOf(LAYOUT)).toEqual([
    { at: START, size: 1024 }, { at: START + 1024, size: 1024 }, { at: START + 6144, size: 4096 },
  ])
  expect(sectorsOf('nothing')).toEqual([])
  // An H7A3's 2 MB in sectors of 8 KB.
  const h7a3 = sectorsOf('@Internal Flash   /0x08000000/256*08Kg')
  expect([h7a3.length, h7a3[0], h7a3[255]]).toEqual([256, { at: 0x08000000, size: 8192 }, { at: 0x081FE000, size: 8192 }])
})

it('writes whole words, and near blocks as one', () => {
  expect(wordsOf([{ at: 9000, data: Uint8Array.of(1) }, { at: 33, data: Uint8Array.of(2) }, { at: 70, data: Uint8Array.of(3) }])
    .map(b => [b.at, b.data.length, b.data.indexOf(3)])).toEqual([[32, 64, 38], [8992, 32, -1]])
})

it('erases, writes, reads back and starts', async () => {
  const chip = new Chip()
  const phases = new Set<DfuPhase>()
  const data = Uint8Array.from({ length: 3000 }, (_, i) => i % 251)
  await writeDfu(chip, [{ at: START + 6144, data }, { at: START, data: Uint8Array.of(7) }], {
    progress: phase => phases.add(phase), sleep,
  })
  expect([...phases, chip.started]).toEqual(['erase', 'write', 'verify', true])
  expect([chip.flash[0], chip.flash[1], chip.flash[1024]]).toEqual([7, 0xFF, 0xAA])
  expect(chip.flash.slice(6144, 9144)).toEqual(data)
})

it('says why it did not write', async () => {
  const write = (chip: Chip, at = START): Promise<void> => (
    writeDfu(chip, [{ at, data: Uint8Array.of(1) }], { progress: () => undefined, sleep }))
  await expect(write(new Chip(), START + 2048)).rejects.toThrow('range')
  await expect(write(Object.assign(new Chip(), { layout: '' }))).rejects.toThrow('layout')
  await expect(write(Object.assign(new Chip(), { fault: 8 }))).rejects.toThrow('protected')
  await expect(write(Object.assign(new Chip(), { fault: 3 }))).rejects.toThrow('refused')
  const chip = new Chip()
  const broken = { ...chip.wire, send: (r: number, v: number, d: Uint8Array) => chip.wire.send(r, v, v > 1 ? d.map(() => 0) : d) }
  await expect(writeDfu({ ...chip, wire: broken }, [{ at: START, data: Uint8Array.of(1) }], { progress: () => undefined, sleep }))
    .rejects.toThrow('mismatch')
})

it('reads a HEX file, and only a whole one', () => {
  expect(readHex(':020000040800F2\n:020000000102FB\n:020002000304F5\n:00000001FF\n'))
    .toEqual([{ at: START, data: Uint8Array.of(1, 2, 3, 4) }])
  expect(() => readHex(':020000000102FB\n')).toThrow('not all of it')
})
