// The app's updates.
import { expect, it, vi } from 'vitest'
import { type UpdateState, type Updater, Updates } from './updates'

/**
 * Updates over an updater that finds a version.
 *
 * @param installs whether it can install them
 * @param found whether it is newer
 * @returns the updates, and what was done
 */
function updates(installs: boolean, found = true) {
  const told: UpdateState[] = []
  const progress: ((p: { percent: number }) => void)[] = []
  const openPage = vi.fn()
  const updater = {
    checkForUpdates: vi.fn(() => Promise.resolve({ isUpdateAvailable: found, updateInfo: { version: '2.0.0' } })),
    downloadUpdate: vi.fn(() => Promise.resolve(progress.forEach(f => f({ percent: 40 })))),
    quitAndInstall: vi.fn(),
    on: (_: string, listener: (p: { percent: number }) => void) => progress.push(listener),
  } satisfies Updater

  return { it: new Updates({ updater, installs, openPage, tell: state => told.push(state) }), told, updater, openPage }
}

it('finds, fetches and installs a newer version, each when asked', async () => {
  const { it: app, told, updater } = updates(true)
  await app.ask('install')
  await app.ask('fetch')
  await app.check()
  expect(updater.downloadUpdate).not.toHaveBeenCalled()
  await app.ask('fetch')
  expect(updater.quitAndInstall).not.toHaveBeenCalled()
  await app.ask('install')
  expect(updater.quitAndInstall).toHaveBeenCalledOnce()
  expect(told.map(state => state.kind)).toEqual(['checking', 'available', 'fetching', 'fetching', 'ready'])
  expect(told).toContainEqual({ kind: 'fetching', version: '2.0.0', percent: 40 })
})

it('shows the page of the releases where it can not install', async () => {
  const { it: app, updater, openPage } = updates(false)
  await app.ask('check')
  await app.ask('fetch')
  expect([openPage.mock.calls.length, updater.downloadUpdate.mock.calls.length]).toEqual([1, 0])
})

it('says that it is the newest, or why that is not known', async () => {
  const { it: app, told, updater } = updates(true, false)
  await app.ask('check')
  updater.checkForUpdates.mockRejectedValueOnce(new Error('No network\nat somewhere'))
  await app.ask('check')
  await app.ask('nonsense')
  expect(told.filter(({ kind }) => kind !== 'checking')).toEqual([{ kind: 'current' }, { kind: 'failed', why: 'No network' }])
})
