// The commands of the link's tools, and the user's own warnings.
import { readForm } from '../backend/linkTools'
import { expect, it } from 'vitest'
import { outputTarget } from '../backend/linkTools'
import { type Warning, warner } from '../flight/warnings'
import { connectTo, heard, testContext, testRegistry } from './testing'

it('sends the link on, signs it, and has the vehicle follow a GPS', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const { link } = ctx.tools
  expect(registry.availability('signing.use')).toMatchObject({ enabled: false })
  connectTo(ctx, heard(false))
  expect(registry.availability('signing.use')).toMatchObject({ reasonKey: 'signing.reason.none' })
  link.passphrase.value = 'secret'
  await registry.invoke('signing.use')
  await registry.invoke('signing.stop')
  await registry.invoke('output.start')
  await registry.invoke('output.stop', { id: 3 })
  await registry.invoke('inspect.rate', { id: 30, hz: 5 })
  expect(registry.availability('follow.start')).toMatchObject({ reasonKey: 'ports.reason.none' })
  expect(ctx.calls.map(({ param }) => param)).toMatchObject([
    { passphrase: 'secret' },
    { passphrase: '' },
    { what: 'mavlink', target: { kind: 'udpout', port: 14_551 } },
    { id: 3 },
    { id: 30, hz: 5 },
  ])
  expect(outputTarget({ ...link.form.value, kind: 'serial' })).toBeNull()
})

it('warns once when a value goes beyond its limit', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('warning.add', { field: 'altitude', side: 'over', limit: 100, text: 'too high' })
  const said: Warning[] = []
  const take = warner(one => said.push(one))
  const at = (altRel: number): void => {
    take(ctx.warnings.value, {
      ...ctx.vehicle.state.value, position: { lat: 0, lon: 0, altMsl: 0, altRel, vn: 0, ve: 0, vd: 0, heading: 0, at: 0 },
    })
  };
  [50, 101, 102, 90, 103].forEach(at)
  expect(said.map(({ text }) => text)).toEqual(['too high', 'too high'])
  await registry.invoke('warning.remove', { index: 0 })
  expect(ctx.warnings.value).toEqual([])
})

it('remembers where the link is sent on, but not that what comes back may control the vehicle', () => {
  const kept = { what: 'mavlink', kind: 'tcpserver', host: '', port: 5760, serial: { path: '', baud: 9600 }, control: true }
  expect(readForm(kept)).toEqual({ ...kept, control: false });
  [{ kind: 'nonsense' }, { port: 'x' }, { serial: null }].forEach(raw => expect(readForm(raw)).toBeUndefined())
})
