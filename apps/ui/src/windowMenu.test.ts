// The Window menu.
import { expect, it } from 'vitest'
import { nextTick, ref } from 'vue'
import type { FlightPanel } from './flight/dock'
import { type WindowMenu, followWindowMenu } from './windowMenu'

it('ticks the panels that are open, and opens and closes those chosen', async () => {
  const open = ref<FlightPanel[]>(['map'])
  const shown: string[][] = []
  const ran: unknown[] = []
  let choose: (id: string) => void = () => undefined
  const menu: WindowMenu = {
    show: ({ panels }) => shown.push(panels.filter(panel => panel.open).map(panel => panel.id)),
    onChosen: listener => {
      choose = listener
    },
  }
  followWindowMenu(menu, () => open.value, key => key, (command, args) => ran.push([command, args.panel]))
  open.value = ['map', 'hud']
  await nextTick()
  expect(shown).toEqual([['map'], ['map', 'hud']]);
  ['map', 'quick', '', 'nonsense'].forEach(id => choose(id))
  expect(ran).toEqual([['view.close', 'map'], ['view.show', 'quick'], ['view.reset', undefined]])
})
