import { describe, expect, it } from 'vitest'
import { PORT_MESSAGE, waitForBackendPort, waitForBackendPorts } from './connect'

describe('waitForBackendPort', () => {
  it('takes the port the shell sends', async () => {
    const waiting = waitForBackendPort(window, 1000)
    const { port1, port2 } = new MessageChannel()
    window.dispatchEvent(new MessageEvent('message', { data: PORT_MESSAGE, source: window, ports: [port1] }))
    const port = await waiting
    expect(port).not.toBeNull()

    const received = new Promise(resolve => {
      port?.listen(resolve)
    })
    port2.postMessage('hello')
    await expect(received).resolves.toBe('hello')
    port1.close()
    port2.close()
  })

  it('ignores other messages and gives up without a shell', async () => {
    const waiting = waitForBackendPort(window, 50)
    window.dispatchEvent(new MessageEvent('message', { data: 'something else', source: window }))
    await expect(waiting).resolves.toBeNull()
  })
})

it('takes the frame path\'s port when the shell sends one', async () => {
  const waiting = waitForBackendPorts(window, 1000)
  const [contract, frames] = [new MessageChannel(), new MessageChannel()]
  window.dispatchEvent(new MessageEvent('message', { data: PORT_MESSAGE, source: window, ports: [contract.port1, frames.port1] }))
  const ports = await waiting
  const received = new Promise(resolve => {
    ports?.frames?.listen(resolve)
  })
  frames.port2.postMessage(new Float64Array([1, 2]))
  expect(Array.from(await received as Float64Array)).toEqual([1, 2])

  for (const channel of [contract, frames]) {
    channel.port1.close()
    channel.port2.close()
  }
})
