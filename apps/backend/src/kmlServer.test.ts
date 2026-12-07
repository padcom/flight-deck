// The vehicle for Google Earth.
import { emptyState } from '@flight-deck/vehicle'
import { request } from 'node:http'
import { expect, it } from 'vitest'
import { KmlServer } from './kmlServer'

const PORT = 56_999

/**
 * Asks the server.
 *
 * @param path for what
 * @param host under which name
 * @returns the status and the answer
 */
function ask(path: string, host: string): Promise<[number | undefined, string]> {
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port: PORT, path, headers: { host } }, response => {
      let text = ''
      response.on('data', (part: Buffer) => {
        text += part.toString()
      })
      response.on('end', () => resolve([response.statusCode, text]))
    }).on('error', reject).end()
  })
}

it('tells this computer where the vehicle is, and no website', async () => {
  const position = { lat: 1, lon: 2, altMsl: 3, altRel: 0, vn: 0, ve: 0, vd: 0, heading: 0, at: 0 }
  const server = new KmlServer(() => ({ ...emptyState(), position }), PORT)
  server.use(true)
  await expect.poll(() => ask('/location.kml', '127.0.0.1').catch(() => [0, ''])).toEqual([200, expect.stringContaining('2,1,3')])
  expect((await ask('/network.kml', 'localhost'))[1]).toContain(`${PORT}/location.kml`)
  expect((await ask('/location.kml', 'evil.example'))[0]).toBe(404)
  server.use(false)
})
