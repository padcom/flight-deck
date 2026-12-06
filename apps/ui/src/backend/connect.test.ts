import { describe, expect, it } from 'vitest'
import { PORT_MESSAGE, waitForBackendPort } from './connect'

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
