// The TCP server.
import { expect, it, vi } from 'vitest'
import { TcpStream, connect } from './tcp'
import { listenTcp } from './tcpServer'

it('writes to everyone connected, reads from them all, and outlives one who leaves', async () => {
  const server = await listenTcp(0, '127.0.0.1')
  const [a, b] = [new TcpStream(await connect(server.port)), new TcpStream(await connect(server.port))]
  await a.write(Uint8Array.of(1))
  expect([...(await server.read())!]).toEqual([1])
  await b.write(Uint8Array.of(2))
  expect([...(await server.read())!]).toEqual([2])
  await server.write(Uint8Array.of(3))
  expect([[...(await a.read())!], [...(await b.read())!]]).toEqual([[3], [3]])
  a.close()
  await vi.waitFor(async () => {
    await server.write(Uint8Array.of(4))
    expect([...(await b.read())!]).toContain(4)
  })
  server.close()
  expect(await server.read()).toBeNull()
  expect(await b.read().catch(() => null)).toBeNull()
})

it('does not listen on a port that is taken', async () => {
  const server = await listenTcp(0, '127.0.0.1')
  await expect(listenTcp(server.port, '127.0.0.1')).rejects.toThrow()
  server.close()
})
