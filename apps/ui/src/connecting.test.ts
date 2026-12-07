// What is done about connections without the user's asking.
import { flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { connectTo, heard, testContext } from './commands/testing'
import { firmwareOf, followConnections, isNewer } from './connecting'

const TARGET = { kind: 'udp', port: 14_550 } as const

it('compares versions, and reads the one a vehicle says', () => {
  expect([isNewer('4.6.3', '4.6.2'), isNewer('4.10.0', '4.9.9'), isNewer('4.6.2', '4.6.2'), isNewer('4.5.9', '4.6.0')])
    .toEqual([true, true, false, false])
  expect(firmwareOf('ArduCopter V4.6.2 (abcd1234)')).toEqual({ kind: 'Copter', version: '4.6.2' })
  expect(firmwareOf('ArduCopter V4.7.0-dev (abcd1234)')).toBeNull()
})

it('makes the last connection again when the settings say so', async () => {
  const ctx = testContext()
  const stored: Record<string, string> = {}
  const storage = {
    getItem: (key: string) => stored[key] ?? null, removeItem: () => undefined,
    setItem: (key: string, value: string) => {
      stored[key] = value
    },
  }
  const request = vi.fn(() => Promise.resolve(null)) as never
  followConnections(ctx, { request }, storage)
  ctx.vehicle.link.value = { kind: 'connected', target: TARGET, system: 1 }
  await flushPromises()
  expect(ctx.calls).toEqual([])
  ctx.preferences.settings.autoConnect.value = true
  followConnections(ctx, { request }, storage)
  expect(ctx.calls).toEqual([{ name: 'connect', param: TARGET }])
})

it('says a newer firmware once', async () => {
  const ctx = testContext()
  const request = vi.fn(() => Promise.resolve([{ channel: 'stable', version: '4.6.3', official: true, url: '' }]))
  const storage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }
  followConnections(ctx, { request: request as never }, storage)
  connectTo(ctx, heard(false))
  ctx.vehicle.link.value = { kind: 'connected', target: TARGET, system: 1 }
  const message = { system: 1, at: 0, severity: 6, text: 'ArduCopter V4.6.2 (abcd1234)' }
  ctx.vehicle.messages.value = [message]
  await flushPromises()
  ctx.vehicle.messages.value = [message, message]
  await flushPromises()
  expect(ctx.pushed).toHaveLength(1)
})
