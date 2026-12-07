import { expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { beepOf, followVario } from './vario'

it('beeps higher the faster it climbs, and not when it stays', () => {
  expect([beepOf(0.2), beepOf(2), beepOf(-2)]).toEqual([null, { hz: 760, ms: 290, rest: 20 }, { hz: 590, ms: 600, rest: 0 }])
})

it('beeps only while it is on', async () => {
  vi.useFakeTimers()
  const started = vi.fn()
  const part = { connect: () => part, gain: {}, frequency: {}, start: started, stop: () => undefined }
  vi.stubGlobal('AudioContext', class {
    currentTime = 0
    createOscillator = () => part
    createGain = () => part
    close = () => Promise.resolve()
  })
  const [on, climb] = [ref(false), ref<number | null>(null)]
  const stop = followVario(on, climb)
  on.value = true
  await nextTick()
  vi.advanceTimersByTime(500)
  expect(started).not.toHaveBeenCalled()
  climb.value = 3
  vi.advanceTimersByTime(800)
  expect(started).toHaveBeenCalledTimes(3)
  on.value = false
  await nextTick()
  vi.advanceTimersByTime(800)
  expect(started).toHaveBeenCalledTimes(3)
  stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
