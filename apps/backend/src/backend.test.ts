import { CONTRACT_VERSION, type Events, type Requests } from '@flight-deck/contract'
import { createClient, portPair } from '@flight-deck/ipc'
import { FrameReader } from '@flight-deck/telemetry'
import { describe, expect, it } from 'vitest'
import { startBackend } from './backend'
import { simOpener } from './sim'

describe('backend', () => {
  it('says who it is', async () => {
    const [uiPort, backendPort] = portPair()
    startBackend(backendPort, { version: '1.2.3', platform: 'linux', arch: 'arm64' })
    const client = createClient<Requests, Events>(uiPort)

    await expect(client.request('app.info')).resolves.toEqual({
      name: 'Flight Deck',
      version: '1.2.3',
      contract: CONTRACT_VERSION,
      platform: 'linux',
      arch: 'arm64',
    })
  })
})

it('lists the computer\'s serial ports', async () => {
  const [uiPort, backendPort] = portPair()
  const ports = [{ path: '/dev/cu.usbmodem1101', manufacturer: 'ArduPilot', vendorId: '1209', productId: '5741' }]
  startBackend(backendPort, { version: '1.2.3', platform: 'darwin', arch: 'arm64' }, { listPorts: () => Promise.resolve(ports) })
  const client = createClient<Requests, Events>(uiPort)

  await expect(client.request('link.ports')).resolves.toEqual(ports)
})

it('sends the frames of every vehicle on the frame path\'s port, and selects a vehicle by request', async () => {
  const [uiPort, backendPort] = portPair()
  const [uiFrames, backendFrames] = portPair()
  const frames = new FrameReader()
  uiFrames.listen(message => frames.take(message))
  const server = startBackend(backendPort, { version: '1.2.3', platform: 'darwin', arch: 'arm64' }, {
    openSim: simOpener(20), frames: backendFrames,
  })
  const client = createClient<Requests, Events>(uiPort)
  const states = new Set<number>()
  client.on('vehicle.state', ({ system }) => states.add(system))
  await client.request('link.connect', { kind: 'sim', vehicles: 2 })
  await new Promise(resolve => {
    setTimeout(resolve, 300)
  })
  expect(frames.systems().toSorted()).toEqual([1, 2])
  expect([...states].toSorted()).toEqual([1, 2])
  expect(await client.request('vehicle.select', { system: 2 })).toEqual({ ok: true })
  expect(await client.request('vehicle.list')).toMatchObject({ selected: 2 })
  expect(await client.request('link.state')).toMatchObject({ kind: 'connected', system: 2 })
  await client.request('link.disconnect')
  server.close()
})
