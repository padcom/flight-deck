// The vehicle store over a backend that answers in memory, with two vehicles on the link: it shows the selected one's state and
// messages, not the other's, and asks for another's when it is selected.
import type { Events, Requests, VehicleList, VehicleState } from '@flight-deck/contract'
import { createServer, portPair } from '@flight-deck/ipc'
import { flushPromises } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { createBackendClient } from './client'
import { createVehicleStore, unknownVehicle } from './vehicle'

/**
 * A vehicle's state, in a mode.
 *
 * @param mode its mode's name
 * @returns the state
 */
function inMode(mode: string): VehicleState {
  const heartbeat = { type: 2, autopilot: 3, mode: 0, modeName: mode, armed: false, systemStatus: 3, at: 1 }

  return { ...unknownVehicle(), heartbeat }
}

const TWO: VehicleList = { selected: 1, vehicles: [{ system: 1, type: 2, lost: false }, { system: 2, type: 2, lost: false }] }

/**
 * A backend with two vehicles, the first selected, and the store over it.
 *
 * @returns the server, what it was asked, and the store
 */
function setup() {
  const [ui, backend] = portPair()
  const asked: string[] = []
  const handlers = {
    'link.state': () => ({ kind: 'connected', target: { kind: 'sim', vehicles: 2 }, system: 1 }),
    'vehicle.list': () => TWO,
    'vehicle.state': (to?: { system?: number }) => {
      asked.push(`state ${to?.system}`)

      return inMode(`MODE OF ${to?.system}`)
    },
    'vehicle.messages': (to?: { system?: number }) => [
      { system: to?.system ?? 0, at: 1, severity: 6, text: `hello from ${to?.system}` },
    ],
    'vehicle.select': ({ system }: { system: number }) => {
      asked.push(`select ${system}`)

      return { ok: true }
    },
  } as unknown as Parameters<typeof createServer<Requests, Events>>[1]
  const server = createServer<Requests, Events>(backend, handlers)

  return { server, asked, store: createVehicleStore(createBackendClient(ui)) }
}

it('catches up with the selected vehicle, and follows its state and messages, not another\'s', async () => {
  const { server, asked, store } = setup()
  await flushPromises()
  expect(`${store.selected.value} ${store.vehicles.value.length} ${store.state.value.heartbeat?.modeName}`).toBe('1 2 MODE OF 1')
  expect(store.messages.value.map(m => m.text)).toEqual(['hello from 1'])
  server.emit('vehicle.state', { system: 2, state: inMode('GUIDED') })
  server.emit('vehicle.message', { system: 2, at: 2, severity: 4, text: 'from two' })
  server.emit('vehicle.state', { system: 1, state: inMode('LOITER') })
  await flushPromises()
  expect(`${store.state.value.heartbeat?.modeName} ${store.messages.value.length}`).toBe('LOITER 1')
  expect(asked).toEqual(['state 1'])
})

it('selects another vehicle through the backend, and shows that one\'s once the backend says so', async () => {
  const { server, asked, store } = setup()
  await flushPromises()
  expect(await store.select(2)).toEqual({ ok: true })
  server.emit('vehicle.list', { ...TWO, selected: 2 })
  await flushPromises()
  expect(`${store.selected.value} ${store.state.value.heartbeat?.modeName}`).toBe('2 MODE OF 2')
  expect(store.messages.value.map(m => m.text)).toEqual(['hello from 2'])
  // A link that ends leaves the last vehicle's state as it was.
  server.emit('vehicle.list', { selected: null, vehicles: [] })
  await flushPromises()
  expect(`${store.selected.value} ${store.state.value.heartbeat?.modeName}`).toBe('null MODE OF 2')
  expect(asked).toEqual(['state 1', 'select 2', 'state 2'])
})
