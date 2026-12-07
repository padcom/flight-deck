import { expect, it } from 'vitest'
import { type Command, ENABLED, type Entry, disabled } from './command'
import { type PaletteProvider, paletteRows } from './palette'
import type { RecentEntry } from './recent'
import { CommandRegistry } from './registry'

const command = (id: string, extra: Partial<Command<unknown>> = {}): Command<unknown> => ({
  id, labelKey: id, groupKey: 'Group', isEnabled: () => ENABLED, run: () => undefined, ...extra,
})

const PARAMS: Entry[] = ['ARMING_CHECK', 'ATC_RAT_RLL_P', 'ARMING_RUDDER'].map(name => ({
  id: 'params.select', args: { name }, label: name, starred: name === 'ARMING_RUDDER',
}))

const params: PaletteProvider = {
  commandId: 'params.select',
  search: query => PARAMS
    .filter(p => p.label.toLowerCase().includes(query.toLowerCase()))
    .toSorted((a, b) => Number(b.starred) - Number(a.starred)),
  resolve: args => PARAMS.find(p => p.args.name === args.name) ?? null,
}

/**
 * The palette's labels for a query.
 *
 * @param recent the recent list
 * @param query the query
 * @returns the labels in order
 */
function labels(recent: RecentEntry[], query: string): string[] {
  const host = { context: () => null, confirm: () => Promise.resolve(true), ask: () => Promise.resolve(null) }
  const registry = new CommandRegistry<unknown>(host)
  registry.register(command('Connect', { weight: 100 }))
  registry.register(command('Arm', { weight: 90 }))
  registry.register(command('Reboot', { weight: 10, dangerous: true }))
  registry.register(command('Plan', { weight: 90, keywordKeys: ['mission'] }))
  registry.register(command('Calibrate compass', { weight: 50, isEnabled: () => disabled('notConnected') }))
  registry.register(command('Hidden', { listed: false }))
  const loiter = { id: 'Mode', args: { mode: 'LOITER' }, label: 'Mode: Loiter' }
  registry.register(command('Mode', { weight: 80, entries: () => [loiter] }))
  registry.register(command('params.select', { listed: false, args: { name: { type: 'string', labelKey: 'Name' } } }))

  return paletteRows({ registry, context: null, recent, providers: [params], say: key => key }, query).map(r => r.label)
}

it('lists recent entries first (parameters too), then by weight and label, never promoting a dangerous one', () => {
  const recent = [{ id: 'Reboot', args: {} }, { id: 'params.select', args: { name: 'ARMING_CHECK' } }, { id: 'Plan', args: {} }]
  expect(labels(recent, '')).toEqual(['ARMING_CHECK', 'Plan', 'Connect', 'Arm', 'Mode: Loiter', 'Calibrate compass', 'Reboot'])
})

it('ranks by match quality first, then recent, then weight', () => {
  expect(labels([], 'c')).toEqual(['Connect', 'Calibrate compass'])
  expect(labels([{ id: 'Calibrate compass', args: {} }], 'c')).toEqual(['Calibrate compass', 'Connect'])
  expect(labels([], 'compass')).toEqual(['Calibrate compass'])
  expect(labels([], 'mission')).toEqual(['Plan'])
})

it('lists parameters only for a query of two characters or more, below every command, starred first', () => {
  expect(labels([], 'a')).toEqual(['Arm', 'Plan', 'Calibrate compass'])
  expect(labels([], 'ar')).toEqual(['Arm', 'ARMING_RUDDER', 'ARMING_CHECK'])
  const recent = [{ id: 'params.select', args: { name: 'ARMING_CHECK' } }]
  expect(labels(recent, 'ar')).toEqual(['ARMING_CHECK', 'Arm', 'ARMING_RUDDER'])
})

it('skips a recent entry that no longer exists', () => {
  expect(labels([{ id: 'params.select', args: { name: 'GONE' } }], '')[0]).toBe('Connect')
})

it('finds a label by its letters in their order, after the labels that have the words, the recent first', () => {
  expect(labels([], 'calcomp')).toEqual(['Calibrate compass'])
  expect(labels([{ id: 'params.select', args: { name: 'ARMING_CHECK' } }], 'armchk')).toEqual(['ARMING_CHECK'])
  expect(labels([], 'cnect')).toEqual(['Connect'])
})
