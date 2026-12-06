import { expect, it, vi } from 'vitest'
import { createClient } from './client'
import { HandlerError, RemoteError } from './errors'
import { createServer } from './server'
import { portPair } from './testing'

interface TestRequests {
  'math.add': { params: { a: number, b: number }, result: number }
  'app.ping': { params: undefined, result: 'pong' }
  'app.fail': { params: undefined, result: never }
  'app.refuse': { params: undefined, result: never }
  'app.slow': { params: undefined, result: string }
}

interface TestEvents {
  'app.tick': number
}

function setup(timeoutMs?: number) {
  const [uiPort, backendPort] = portPair()
  const server = createServer<TestRequests, TestEvents>(backendPort, {
    'math.add': ({ a, b }) => a + b,
    'app.ping': () => 'pong' as const,
    'app.fail': () => {
      throw new Error('broken')
    },
    'app.refuse': () => {
      throw new HandlerError('not-connected', 'No vehicle')
    },
    'app.slow': () => new Promise<string>(() => {}),
  })
  const client = createClient<TestRequests, TestEvents>(uiPort, timeoutMs === undefined ? {} : { timeoutMs })

  return { server, client }
}

it('answers a request with parameters', async () => {
  const { client } = setup()
  await expect(client.request('math.add', { a: 2, b: 3 })).resolves.toBe(5)
})

it('answers a request without parameters', async () => {
  const { client } = setup()
  await expect(client.request('app.ping')).resolves.toBe('pong')
})

it('keeps concurrent requests apart', async () => {
  const { client } = setup()
  const results = await Promise.all([1, 2, 3].map(n => client.request('math.add', { a: n, b: n })))
  expect(results).toEqual([2, 4, 6])
})

it('reports a thrown error as failed', async () => {
  const { client } = setup()
  await expect(client.request('app.fail')).rejects.toMatchObject({ code: 'failed', message: 'broken' })
})

it('passes on the code a handler chose', async () => {
  const { client } = setup()
  const error = await client.request('app.refuse').catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(RemoteError)
  expect(error).toMatchObject({ code: 'not-connected', message: 'No vehicle' })
})

it('refuses an unknown request', async () => {
  const { client } = setup()
  await expect(client.request('no.such' as 'app.ping')).rejects.toMatchObject({ code: 'unknown-method' })
})

it('times out a request with no answer', async () => {
  vi.useFakeTimers()

  try {
    const { client } = setup(1000)
    const answer = client.request('app.slow')
    vi.advanceTimersByTime(1000)
    await expect(answer).rejects.toMatchObject({ code: 'timeout' })
  } finally {
    vi.useRealTimers()
  }
})

it('fails waiting requests when closed', async () => {
  const { client } = setup()
  const answer = client.request('app.slow')
  client.close()
  await expect(answer).rejects.toMatchObject({ code: 'closed' })
  await expect(client.request('app.ping')).rejects.toMatchObject({ code: 'closed' })
})

it('delivers events until the listener stops', async () => {
  const { client, server } = setup()
  const heard: number[] = []
  const stop = client.on('app.tick', tick => heard.push(tick))
  server.emit('app.tick', 1)
  await Promise.resolve()
  stop()
  server.emit('app.tick', 2)
  await Promise.resolve()
  expect(heard).toEqual([1])
})

it('ignores messages that are not its own', async () => {
  const [uiPort, backendPort] = portPair()
  const client = createClient<TestRequests, TestEvents>(uiPort)
  createServer<TestRequests, TestEvents>(backendPort, { 'app.ping': () => 'pong' as const } as never)
  backendPort.postMessage('noise')
  backendPort.postMessage({ kind: 'response', id: 999, ok: true, result: 1 })
  await expect(client.request('app.ping')).resolves.toBe('pong')
})
