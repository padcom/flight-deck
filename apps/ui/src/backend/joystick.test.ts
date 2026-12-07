// The joystick: what its sticks come to, and that it gives the vehicle back.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { type JoystickParts, type Pad, createJoystickStore, limitsOf, pulseOf } from './joystick'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const PAD: Pad = { id: 'Stick', axes: [0.5, -1], buttons: [{ value: 1 }] }
const LIMITS = { min: 1100, trim: 1520, max: 1900 }
const CHANNEL = { source: 'axis:0', reverse: false, expo: 0 }

it('makes pulses of the sticks', () => {
  const pulse = (change: Partial<typeof CHANNEL>): number => pulseOf(PAD, { ...CHANNEL, ...change }, LIMITS)
  expect(pulse({})).toBe(1710)
  expect(pulse({ reverse: true })).toBe(1310)
  expect(pulse({ source: 'axis:1' })).toBe(1100)
  expect(pulse({ source: 'button:0' })).toBe(1900)
  expect(pulse({ expo: 100 })).toBe(1568)
  expect([pulse({ source: '' }), pulse({ source: 'axis:9' }), pulse({ source: 'button:9' })]).toEqual([-1, -1, -1])
})

it('takes the pulses from the radio calibration, the throttle\'s evenly', () => {
  const params: Record<string, number> = { RC1_MIN: 1100, RC1_TRIM: 1520, RC1_MAX: 1900, RC3_MIN: 1000, RC3_TRIM: 1000 }
  const limits = limitsOf(name => params[name])
  expect(limits(1)).toEqual(LIMITS)
  expect(limits(3)).toEqual({ min: 1000, trim: 1500, max: 2000 })
})

/**
 * A joystick in a window.
 *
 * @returns the store, what the backend was asked, the window, and what the backend says
 */
function rig() {
  const asked: { method: string, params: unknown }[] = []
  const now = { front: true, pad: PAD as Pad | null }
  const kept: Record<string, string> = {}
  const heard: ((state: unknown) => void)[] = []
  const parts: JoystickParts = {
    pads: () => [null, now.pad], inFront: () => now.front,
    storage: {
      getItem: key => kept[key] ?? null,
      setItem: (key, value) => {
        kept[key] = value
      },
      removeItem: () => undefined,
    },
  }
  const client = {
    request: (method: string, params?: unknown) => {
      asked.push({ method, params })

      return Promise.resolve({ ok: true })
    },
    on: (_: string, f: (state: unknown) => void) => {
      heard.push(f)

      return () => undefined
    },
  } as unknown as Parameters<typeof createJoystickStore>[0]
  const make = () => createJoystickStore(client, [], parts)

  return { make, asked, now, kept, say: (state: unknown) => heard.forEach(f => f(state)) }
}

it('gives the sticks while it flies, and stops when told', async () => {
  const { make, asked } = rig()
  const store = make()
  const ended = vi.fn()
  store.channels.value = [CHANNEL]
  await store.start(() => LIMITS, ended)
  vi.advanceTimersByTime(100)
  expect(asked.at(-1)).toEqual({ method: 'joystick.sticks', params: { pulses: [1710] } })
  await store.stop()
  expect(asked.at(-1)!.method).toBe('joystick.stop')
  const { length } = asked
  vi.advanceTimersByTime(500)
  expect(asked).toHaveLength(length)
  expect(ended).not.toHaveBeenCalled()
})

it('gives the vehicle back when the window goes behind, the joystick goes, or the backend says so', async () => {
  const { make, asked, now, say } = rig()
  const store = make()
  const ended = vi.fn()
  await store.start(() => LIMITS, ended)
  now.front = false
  vi.advanceTimersByTime(50)
  expect(asked.at(-1)!.method).toBe('joystick.stop')
  now.front = true
  await store.start(() => LIMITS, ended)
  now.pad = null
  vi.advanceTimersByTime(50)
  await store.start(() => LIMITS, ended)
  say({ on: false, reasonKey: 'joystick.reason.silent' })
  expect(ended.mock.calls.flat()).toEqual(['joystick.reason.unfocused', 'joystick.reason.gone', 'joystick.reason.silent'])
  expect(store.on.value).toBe(false)
})

it('keeps what was chosen, and takes nothing that is none', async () => {
  const { make, kept } = rig()
  const store = make()
  store.channels.value = [CHANNEL]
  await Promise.resolve()
  expect(make().channels.value[0]).toEqual(CHANNEL)
  kept['flight-deck:joystick'] = '[{"source":"x"}, 3'
  expect(make().channels.value).toHaveLength(8)
  kept['flight-deck:joystick'] = '[{"source":"x","expo":"a"}]'
  expect(make().channels.value[0]).toEqual({ source: '', reverse: false, expo: 0 })
})
