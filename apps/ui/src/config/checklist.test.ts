// The organisation checklist (docs/ELECTRON-UI.md, "Testing"): for every page of the trees whose screen has parameter fields, the
// page as it renders for a vehicle that has every parameter shows each group, field and action of its spec (overrides applied),
// in the spec's order. The list is made from the spec here, by its own walk, not by the descriptor the page is drawn from.
import { mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import { PARAMS } from '../backend/params'
import { VEHICLE } from '../backend/vehicle'
import { testContext } from '../commands/testing'
import { i18n } from '../i18n'
import ConfigPage from './ConfigPage.vue'
import { type ScreenSpec, type SpecControl, describePage } from './descriptor'
import { PAGES } from './pages'
import { paramSpecOf } from './specs'

afterEach(() => {
  document.body.innerHTML = ''
})

/** The specs of the pages with parameter fields, once each (Copter's tuning is two pages), in the trees' order. */
const CHECKED: ScreenSpec[] = [...new Set(PAGES.flatMap(page => paramSpecOf(page.screen) ?? []))]

/**
 * A control's words, as shown.
 *
 * @param control the control
 * @returns them, trimmed
 */
const wordsOf = (control: SpecControl): string => (control.label ?? control.text ?? '').trim()

/**
 * Whether a control is a field: one of MP's Mavlink* controls with parameters.
 *
 * @param control the control
 * @returns true when it is
 */
const isField = (control: SpecControl): boolean => control.type.startsWith('Mavlink') && (control.params?.length ?? 0) > 0

/**
 * A field's entry: its parameter, unless the page lists it already.
 *
 * @param name the parameter
 * @param seen the parameters listed already
 * @returns the entry, or none
 */
function fieldOf(name: string, seen: Set<string>): string[] {
  if (seen.has(name)) {
    return []
  }
  seen.add(name)

  return [`field ${name}`]
}

/**
 * Whether a control is a group of the page: a GroupBox or Panel with words and a field in it.
 *
 * @param control the control
 * @param inner the entries of what is in it
 * @returns true when it is
 */
function isGroup(control: SpecControl, inner: readonly string[]): boolean {
  const named = ['GroupBox', 'Panel'].includes(control.type) && wordsOf(control) !== ''

  return named && inner.some(entry => entry.startsWith('field'))
}

/**
 * Whether a control is an action of the page: a button with handlers and words, that starts shown.
 *
 * @param control the control
 * @returns true when it is
 */
function isAction(control: SpecControl): boolean {
  const button = ['MyButton', 'Button'].includes(control.type) && control.events !== undefined

  return button && control.visible !== false && wordsOf(control) !== ''
}

/**
 * The groups and fields of controls, in order: a field as its first parameter (once a page), a GroupBox or Panel with words and
 * a field in it as its heading over its own.
 *
 * @param controls the controls
 * @param seen the parameters listed already
 * @returns the entries
 */
function itemsOf(controls: readonly SpecControl[], seen: Set<string>): string[] {
  return controls.flatMap(control => {
    if (isField(control)) {
      return fieldOf(control.params![0]!, seen)
    }
    const inner = itemsOf(control.children ?? [], seen)

    return isGroup(control, inner) ? [`group ${wordsOf(control)}`, ...inner] : inner
  })
}

/**
 * The actions of controls, in order, at any depth: the buttons with handlers and words that start shown, but those that write
 * or read the parameters, which other buttons do here.
 *
 * @param controls the controls
 * @returns the entries
 */
function actionsOf(controls: readonly SpecControl[]): string[] {
  return controls.flatMap(control => {
    const own = isAction(control) && !/^but_(?:write|refresh)/iu.test(control.name) ? [`action ${wordsOf(control)}`] : []

    return [...own, ...actionsOf(control.children ?? [])]
  })
}

/**
 * What the page shows, in order: its headings, its fields and its actions.
 *
 * @param root the page
 * @returns the entries
 */
function rendered(root: Element): string[] {
  return [...root.querySelectorAll('.kit-section-label, [data-param], [data-action]')].map(element => {
    const param = element.getAttribute('data-param')
    const kind = element.hasAttribute('data-action') ? 'action' : 'group'

    return param === null ? `${kind} ${element.textContent.trim()}` : `field ${param}`
  })
}

it('checks every page with parameter fields', () => {
  expect(CHECKED.map(spec => spec.name))
    .toEqual(expect.arrayContaining(['ConfigFailSafe', 'ConfigAC_Fence']))
})

/** The checked specs as the table of `it.each`: name, spec. */
const TABLE = CHECKED.map(spec => [spec.name, spec] as const)

it.each(TABLE)('%s shows its spec\'s groups, fields and actions, in order', (_, spec) => {
  const ctx = testContext()
  const wrapper = mount(ConfigPage, {
    props: { page: describePage(spec, () => true), title: spec.name },
    global: { plugins: [i18n], provide: { [PARAMS]: ctx.params, [VEHICLE]: ctx.vehicle }, stubs: { CommandButton: true } },
  })
  expect(rendered(wrapper.element)).toEqual([...itemsOf(spec.controls, new Set()), ...actionsOf(spec.controls)])
})
