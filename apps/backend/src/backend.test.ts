import { CONTRACT_VERSION, type Events, type Requests } from '@flight-deck/contract'
import { createClient, portPair } from '@flight-deck/ipc'
import { describe, expect, it } from 'vitest'
import { startBackend } from './backend'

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
