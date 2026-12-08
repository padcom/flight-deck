// The vehicle's files, on the simulator.
import type { FtpProgress, ParamsState } from '@flight-deck/contract'
import { MavLinkConnection, MemoryStream } from '@flight-deck/mavlink'
import { SimulatedAutopilot } from '@flight-deck/sim'
import { expect, it } from 'vitest'
import { unknownState } from './firmware.testdata'
import { VehicleFiles } from './vehicleFiles'

/**
 * The files of a simulated vehicle.
 *
 * @param armed whether it is said to be armed
 * @param params where the parameter download is
 * @returns the files, the vehicle and the progress told
 */
function files(armed = false, params: ParamsState = { kind: 'none' }) {
  const [near, far] = MemoryStream.pair()
  const sim = new SimulatedAutopilot(far)
  sim.start(1000)
  const conn = new MavLinkConnection(near)
  void conn.run()
  sim.fsFiles.set('/APM/a.txt', Uint8Array.from([1, 2, 3]))
  const told: (FtpProgress | null)[] = []
  const link = {
    connection: () => ({ conn, target: { system: 1, component: 1 } }),
    vehicle: () => unknownState(armed),
    paramsState: () => params,
  }

  return { vehicle: new VehicleFiles(link, p => told.push(p)), sim, told }
}

it('lists and reads files', async () => {
  const { vehicle, sim } = files()
  expect(await vehicle.list('/')).toMatchObject({ ok: true, entries: [{ name: 'APM', directory: true }] })
  expect(await vehicle.list('/APM')).toMatchObject({ entries: [{ name: 'a.txt', size: 3 }] })
  expect(await vehicle.read('/APM/a.txt')).toEqual({ ok: true, data: Uint8Array.from([1, 2, 3]) })
  expect(await vehicle.read('/no')).toMatchObject({ ok: false })
  expect(await vehicle.sum('/APM/a.txt')).toEqual({ ok: true, sum: expect.any(Number) as number })
  expect(await vehicle.sum('/no')).toMatchObject({ ok: false })
  sim.stop()
})

it('writes a file and checks it, renames it and removes it', async () => {
  const { vehicle, sim, told } = files()
  const data = Uint8Array.from({ length: 600 }, (_, i) => i & 255)
  expect(await vehicle.mkdir('/APM/scripts')).toEqual({ ok: true })
  expect(await vehicle.write('/APM/scripts/b.lua', data)).toEqual({ ok: true })
  expect(sim.fsFiles.get('/APM/scripts/b.lua')).toEqual(data)
  expect(told).toContainEqual({ path: '/APM/scripts/b.lua', bytes: 478, total: 600 })
  expect(await vehicle.rename('/APM/scripts/b.lua', '/APM/scripts/c.lua')).toEqual({ ok: true })
  expect(await vehicle.remove('/APM/scripts/c.lua', false)).toEqual({ ok: true })
  expect(await vehicle.mkdir('/APM/scripts/inside')).toEqual({ ok: true })
  expect(await vehicle.write('/APM/scripts/inside/d.lua', data)).toEqual({ ok: true })
  expect(await vehicle.remove('/APM/scripts', true)).toEqual({ ok: true })
  expect([...sim.fsFiles.keys()]).toEqual(['/APM/a.txt'])
  sim.ftpMode = 'badcrc'
  expect(await vehicle.write('/APM/d', data)).toMatchObject({ ok: false, reasonKey: 'ftp.reason.FTP_DIFFERS' })
  sim.stop()
})

it('changes nothing while armed, and waits for the parameter download', async () => {
  const armed = files(true)
  expect(await armed.vehicle.remove('/APM/a.txt', false)).toMatchObject({ reasonKey: 'ftp.reason.armed' })
  expect(await armed.vehicle.list('/APM')).toMatchObject({ ok: true })
  armed.sim.stop()
  const busy = files(false, { kind: 'downloading', received: 0, total: 0, method: null })
  expect(await busy.vehicle.list('/')).toMatchObject({ reasonKey: 'ftp.reason.busy' })
  busy.sim.stop()
})

it('does one thing at a time, and can be stopped', async () => {
  const { vehicle, sim } = files()
  sim.ftpMode = 'silent'
  const first = vehicle.list('/')
  expect(await vehicle.list('/')).toMatchObject({ reasonKey: 'ftp.reason.busy' })
  vehicle.stop()
  expect(await first).toMatchObject({ reasonKey: 'ftp.reason.FTP_ABORTED' })
  await vehicle.idle()
  sim.stop()
})
