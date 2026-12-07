// The commands of the recordings.
import { expect, it } from 'vitest'
import { testContext, testRegistry } from './testing'

it('plays, pauses and goes to a place in the recording that is played', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  expect(registry.availability('replay.pause')).toMatchObject({ reasonKey: 'replay.reason.none' })
  ctx.tools.replay.state.value = { name: 'a', position: 0, duration: 9, speed: 1 }
  await registry.invoke('replay.pause')
  await registry.invoke('replay.play', { speed: 2 })
  await registry.invoke('replay.seek', { position: 3 })
  expect(ctx.calls.map(({ param }) => param)).toEqual([{ speed: 0 }, { speed: 2 }, { position: 3 }])
})
