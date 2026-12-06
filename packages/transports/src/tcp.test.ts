import { type Server, type Socket, createServer } from 'node:net'
import { expect, it } from 'vitest'
import { TcpStream, connect } from './tcp'

/**
 * A server on a port the system picks, and the first connection it accepts.
 *
 * @returns the server, its port and the accepted connection to come
 */
async function listen(): Promise<{ server: Server, port: number, accepted: Promise<Socket> }> {
  const server = createServer()
  const accepted = new Promise<Socket>(resolve => {
    server.once('connection', resolve)
  })
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()

  return { server, port: typeof address === 'object' && address !== null ? address.port : 0, accepted }
}

it('carries bytes both ways over TCP, and ends reads when the other end closes', async () => {
  const { server, port, accepted } = await listen()
  const client = new TcpStream(await connect(port))
  const remote = new TcpStream(await accepted)
  await client.write(Uint8Array.of(1, 2, 3))
  expect([...(await remote.read())!]).toEqual([1, 2, 3])
  await remote.write(Uint8Array.of(4))
  expect([...(await client.read())!]).toEqual([4])
  client.close()
  expect(await remote.read()).toBeNull()
  expect(await client.read()).toBeNull()
  remote.close()
  server.close()
})

it('refuses to connect where nobody listens', async () => {
  const { server, port } = await listen()
  await new Promise(resolve => {
    server.close(resolve)
  })
  await expect(connect(port)).rejects.toThrow()
})
