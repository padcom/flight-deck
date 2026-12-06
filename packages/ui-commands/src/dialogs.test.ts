// The registry's questions as state: one open at a time, answered once, prefilled by the app.
import { type Args, type Command, ENABLED } from '@flight-deck/commands'
import { expect, it } from 'vitest'
import { type CommandDialogState, type DialogRequest, createCommandDialogs } from './dialogs'

/**
 * Answers the open question.
 *
 * @param dialogs the questions
 * @param value the answer
 */
function answer(dialogs: CommandDialogState, value: boolean | Args | null): void {
  const open = dialogs.current.value as { answer(value: unknown): void } | null
  open?.answer(value)
}

/** The kinds a question can be. */
type Kind = DialogRequest['kind']

const TAKEOFF: Command<unknown> = {
  id: 'vehicle.takeoff',
  labelKey: 'takeoff',
  groupKey: 'vehicle',
  args: { altitude: { type: 'number', labelKey: 'alt' } },
  isEnabled: () => ENABLED,
  run: () => undefined,
}

it('opens a confirmation and settles with the answer, closing it', async () => {
  const dialogs = createCommandDialogs()
  const answered = dialogs.confirm({ titleKey: 't', bodyKey: 'b' })
  expect(dialogs.current.value?.kind).toBe<Kind>('confirm')
  answer(dialogs, true)
  await expect(answered).resolves.toBe(true)
  expect(dialogs.current.value).toBeNull()
})

it('opens an asking dialog with the app\'s prefill and settles with the arguments', async () => {
  const dialogs = createCommandDialogs({ prefill: (_command, last) => ({ altitude: 10, ...last }) })
  const asked = dialogs.ask(TAKEOFF, {})
  expect(dialogs.current.value).toMatchObject({ kind: 'ask', command: TAKEOFF, prefill: { altitude: 10 } })
  answer(dialogs, { altitude: 30 })
  await expect(asked).resolves.toEqual({ altitude: 30 })
})

it('prefills with the values used last time when the app adds nothing', () => {
  const dialogs = createCommandDialogs()
  void dialogs.ask(TAKEOFF, { altitude: 25 })
  expect(dialogs.current.value).toMatchObject({ prefill: { altitude: 25 } })
})

it('cancels the open question when another comes', async () => {
  const dialogs = createCommandDialogs()
  const first = dialogs.confirm({ titleKey: 't', bodyKey: 'b' })
  const second = dialogs.ask(TAKEOFF, {})
  await expect(first).resolves.toBe(false)
  expect(dialogs.current.value?.kind).toBe('ask')
  answer(dialogs, null)
  await expect(second).resolves.toBeNull()
})

it('opens an asking dialog once the app\'s choices are known, and prefills knowing them', async () => {
  const choices = { altitude: [{ value: '20', label: '20 m' }] }
  const dialogs = createCommandDialogs({
    choices: () => Promise.resolve(choices),
    prefill: (_command, last, known) => ({ altitude: Number(known.altitude?.[0]?.value), ...last }),
  })
  const asked = dialogs.ask(TAKEOFF, {})
  expect(dialogs.current.value).toBeNull()
  await Promise.resolve()
  await Promise.resolve()
  expect(dialogs.current.value).toMatchObject({ kind: 'ask', prefill: { altitude: 20 }, choices })
  answer(dialogs, null)
  await expect(asked).resolves.toBeNull()
})

it('opens an asking dialog without choices when the app fails to give them', async () => {
  const dialogs = createCommandDialogs({ choices: () => Promise.reject(new Error('no backend')) })
  const asked = dialogs.ask(TAKEOFF, { altitude: 5 })
  await new Promise(resolve => {
    setTimeout(resolve, 0)
  })
  expect(dialogs.current.value).toMatchObject({ kind: 'ask', prefill: { altitude: 5 }, choices: {} })
  answer(dialogs, null)
  await asked
})
