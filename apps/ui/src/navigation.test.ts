import { expect, it } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import { type Navigation, SCREENS, type Screen, type ScreenComponent, createScreens, navigationOf } from './navigation'

const stubs = Object.fromEntries(SCREENS.map(name => [name, { template: name }])) as Record<Screen, ScreenComponent>
const at = ({ screen, page }: Navigation) => [screen.value, page.value]

it('goes to screens and pages, and back to the page chosen last in each', async () => {
  const navigation = navigationOf(createScreens(createMemoryHistory(), stubs))
  expect(at(navigation)).toEqual(['flight', null])
  await navigation.go('setup')
  expect(at(navigation)).toEqual(['setup', null])
  await navigation.go('setup', 'setup.compass')
  await navigation.go('config', 'config.planner')
  await navigation.go('plan')
  expect(at(navigation)).toEqual(['plan', null])
  await navigation.go('setup')
  expect(at(navigation)).toEqual(['setup', 'setup.compass'])
  await navigation.go('config')
  expect(at(navigation)).toEqual(['config', 'config.planner'])
})

it('shows Flight Data for an address that is no screen', async () => {
  const router = createScreens(createMemoryHistory(), stubs)
  await router.push('/nowhere/at/all')
  expect(at(navigationOf(router))).toEqual(['flight', null])
})
