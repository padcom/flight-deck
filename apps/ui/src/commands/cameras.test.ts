// The commands of the user's own cameras.
import { expect, it } from 'vitest'
import { FIRST_FORM, surveyArgs, surveyOf, withCamera } from '../plan/surveyForm'
import { testContext, testRegistry } from './testing'

it('keeps a camera under a name, and takes it away', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  expect(registry.availability('camera.remove')).toMatchObject({ reasonKey: 'plan.reason.noCameras' })
  ctx.areas.survey.value = { ...FIRST_FORM, numbers: { ...FIRST_FORM.numbers, focal: 10 } }
  await registry.invoke('camera.save', { name: ' Mine ', pixels: 1000 })
  expect(ctx.areas.survey.value.camera).toBe('Mine')
  const form = withCamera(FIRST_FORM, 'Mine', ctx.cameras.value)
  expect(form.numbers.focal).toBe(10)
  expect(surveyOf([], form, null, ctx.cameras.value).resolution).toBeCloseTo(6.6, 5)
  expect(surveyArgs({ ...form, turned: true })).toMatchObject({ sensorWidth: 8.8, sensorHeight: 13.2, spiral: false })
  await registry.invoke('camera.remove', { name: 'Mine' })
  expect(ctx.cameras.value).toEqual({})
})

it('takes the camera from a picture, and the lines along the longest side', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  await registry.invoke('camera.photo')
  expect(ctx.pushed).toHaveLength(0)
  ctx.chosenBytes.value = { name: 'a.jpg', data: Uint8Array.of(1, 2, 3, 4) }
  await registry.invoke('camera.photo')
  expect(ctx.pushed).toHaveLength(1)
  ctx.areas.change({ polygon: [{ lat: 52, lon: 21 }, { lat: 52, lon: 21.01 }, { lat: 52.001, lon: 21.01 }] })
  await registry.invoke('survey.longest')
  expect(ctx.areas.survey.value?.numbers.angle).toBeGreaterThan(80)
})
