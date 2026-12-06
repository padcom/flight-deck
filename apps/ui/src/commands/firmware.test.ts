// Install Firmware's commands.
import { expect, it } from 'vitest'
import { connectTo, heard, testContext, testRegistry } from './testing'

it('installs what is chosen once confirmed, never while armed', async () => {
  const ctx = testContext()
  const { registry, asked } = testRegistry(ctx)
  expect(await registry.invoke('firmware.install')).toMatchObject({ status: 'disabled' })
  await ctx.firmware.choose({ url: 'x' })
  connectTo(ctx, heard(true))
  expect(await registry.invoke('firmware.install')).toMatchObject({ status: 'disabled' })
  connectTo(ctx, heard(false))
  await registry.invoke('firmware.install')
  expect(asked).toHaveLength(1)
  expect(ctx.calls.map(c => c.name)).toEqual(['firmwareFlash'])
})

it('takes a file, with its own words when it has some', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('firmware.file')
  expect(ctx.firmware.chosen.value.file).toBeNull()
  ctx.chosenFile.value = '{"summary":"CubeOrange"}'
  await registry.invoke('firmware.file')
  expect(ctx.firmware.chosen.value.file).toEqual({ text: '{"summary":"CubeOrange"}', summary: 'CubeOrange' })
  ctx.chosenFile.value = 'no'
  await registry.invoke('firmware.file')
  expect(ctx.firmware.chosen.value.file?.summary).toBe('')
})

it('stops a writing only before it erases', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  expect(await registry.invoke('firmware.cancel')).toMatchObject({ status: 'disabled' })
  ctx.firmware.state.value = { phase: 'wait', progress: 0, erased: false }
  await registry.invoke('firmware.cancel')
  ctx.firmware.state.value = { phase: 'erase', progress: 0, erased: true }
  expect(await registry.invoke('firmware.cancel')).toMatchObject({ status: 'disabled' })
  expect(ctx.calls.map(c => c.name)).toEqual(['firmwareCancel'])
})
