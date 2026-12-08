// The commands of the vehicle's files.
import { expect, it } from 'vitest'
import { ordered, parentOf, within } from '../backend/ftp'
import { ftpCommands } from './ftp'
import { testContext } from './testing'

const { commands, pairs } = ftpCommands()
const command = (id: string) => [...commands, ...pairs].find(c => c.id === id)!
const FILE = { name: 'a.txt', directory: false, size: 3, time: null }
const FOLDER = { ...FILE, name: 'logs', directory: true }

it('joins paths and orders entries', () => {
  expect([within('/', 'a'), within('/APM', 'a'), within('@SYS', 'a')]).toEqual(['/a', '/APM/a', '@SYS/a'])
  expect([parentOf('/APM/logs'), parentOf('/APM'), parentOf('/'), parentOf('@SYS')]).toEqual(['/APM', '/', '/', '/'])
  expect(ordered([{ ...FILE, name: '10' }, { ...FILE, name: '9' }, FOLDER]).map(e => e.name)).toEqual(['logs', '9', '10'])
})

it('says why a file cannot be copied or changed', () => {
  const ctx = testContext()
  const why = (id: string) => {
    const now = command(id).isEnabled!(ctx, {})

    return now.enabled ? null : now.reasonKey
  }
  expect([why('ftp.refresh'), why('ftp.stop')]).toEqual(['vehicle.notConnected', 'ftp.reason.idle'])
  ctx.vehicle.link.value = { kind: 'connected', target: { kind: 'sim' }, system: 1 }
  expect([why('ftp.upload'), why('ftp.download')].every(reason => reason !== null)).toBe(true)
})

it('never writes over a file', async () => {
  const ctx = testContext()
  ctx.outcome.value = { ok: false, reasonKey: 'ftp.reason.FTP_TIMEOUT' }
  ctx.tools.ftp.entries.value = [FILE]
  ctx.chosenBytes.value = { name: 'A.TXT', data: new Uint8Array(1) }
  await command('ftp.upload').run(ctx, {})
  await command('ftp.folder').run(ctx, { name: 'a.txt' })
  expect(ctx.calls.filter(call => call.name.startsWith('ftp.'))).toEqual([])
  ctx.chosenBytes.value = { name: 'b.txt', data: new Uint8Array(1) }
  await command('ftp.upload').run(ctx, {})
  await command('ftp.folder').run(ctx, { name: 'new' })
  expect(ctx.calls.map(call => call.name).filter(name => /ftp\.(?:write|mkdir)/u.test(name))).toEqual(['ftp.write', 'ftp.mkdir'])
})

it('copies what was dropped until one can\'t be, and asks for a checksum', async () => {
  const ctx = testContext()
  ctx.outcome.value = { ok: false, reasonKey: 'ftp.reason.FTP_TIMEOUT' }
  ctx.tools.ftp.entries.value = [FILE]
  const [data, dropped] = [new Uint8Array(1), ctx.tools.ftp.dropped]
  dropped.value = ['x', 'y'].map(name => ({ name, data }))
  await command('ftp.drop').run(ctx, {})
  expect(ctx.calls.filter(call => call.name === 'ftp.write')).toHaveLength(1)
  expect(dropped.value).toEqual([])
  ctx.tools.ftp.chosen.value = [FILE]
  await command('ftp.sum').run(ctx, {})
  expect(ctx.calls.some(call => call.name === 'ftp.sum')).toBe(true)
})

it('names what is removed, and says that a folder goes with what is in it', () => {
  const ctx = testContext()
  const asked = (chosen: typeof FILE[]) => {
    ctx.tools.ftp.chosen.value = chosen

    return command('ftp.remove').confirmation!(ctx, {})
  }
  expect(asked([FILE])).toMatchObject({ bodyKey: 'cmd.ftp.removeBody', params: { names: 'a.txt' } })
  expect(asked([FILE, FOLDER])).toMatchObject({ bodyKey: 'cmd.ftp.removeFolderBody', params: { names: 'a.txt, logs' } })
  expect(asked(Array.from({ length: 7 }, () => FILE))).toMatchObject({ params: { names: `${'a.txt, '.repeat(5)}…` } })
})

it('removes each of those chosen until one can\'t be', async () => {
  const ctx = testContext()
  ctx.tools.ftp.chosen.value = [FILE, FOLDER]
  ctx.outcome.value = { ok: false, reasonKey: 'ftp.reason.FTP_PROTECTED' }
  await command('ftp.remove').run(ctx, {})
  expect(ctx.calls.filter(call => call.name === 'ftp.remove')).toHaveLength(1)
  ctx.outcome.value = { ok: true, entries: [] } as unknown as typeof ctx.outcome.value
  ctx.tools.ftp.chosen.value = [FILE, FOLDER]
  await command('ftp.remove').run(ctx, {})
  expect(ctx.calls.filter(call => call.name === 'ftp.remove')).toHaveLength(3)
})
