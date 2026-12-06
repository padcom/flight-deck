// A Mission Planner screen spec (specs/config/*.json, tools/mp-extract) as a parameter page (docs/ELECTRON-UI.md, "Parameter
// pages as descriptors"): its sections and parameters, in the spec's order, with what the spec adds to ArduPilot's metadata.
// Pure: the page is made for the parameters a vehicle has, and becomes PanelForm rows in rows.ts.
//
// The rules:
// - Controls are walked in order. A Mavlink* control with parameters (MavlinkNumericUpDown, MavlinkComboBox, MavlinkCheckBox: the
//   only Mavlink* types the specs bind) is a parameter: the first of its `params` that the vehicle has (RTL_ALT_M, else RTL_ALT);
//   none, and the control is left out. A parameter is shown once per page.
// - Its label: an override's (overrides.ts: `label`, or `labelFrom` another control); else in a TableLayoutPanel the Label in
//   column 0 of its row; else the Labels just before a run of parameter controls, in order (Label, Label, field, field: the first
//   field takes the first Label); else a check box's own text; else none, and the form says the metadata's description.
// - A GroupBox (or Panel) is a section: its text is the heading, given only when the section has a parameter. Other containers
//   (TableLayoutPanel, FlowLayoutPanel, SplitContainer) only hold their children.
// - Its range: that of the setup call for the chosen parameter, in the unit shown (stored = shown × scale), where it says one
//   (min and max both 0 or an increment of 0 say none); the scale is the call's, or `fromDistDisplayUnit(n)`'s n (Flight Deck
//   shows SI units). Where the scale is not known, the range is not used. The metadata gives the rest.
// - A check box's values ({on, off}) make it a choice of two.
// - Buttons with handlers are the page's actions: listed, not wired yet. Everything else (pictures, progress bars, plain inputs)
//   is not a parameter and is left out.
// - Words: every text used is a message `config.<Screen>.<control>`, generated from the specs into i18n/locales/config.en.json
//   (messages.test.ts): the spec's English labels as keys in the one `en` catalog, as ELECTRON-UI.md decides.

import { compact } from '@flight-deck/param-metadata'

/** A setup call's or a control's range, as the spec says it. */
export interface SpecRange {
  /** The lowest, shown. */
  min?: number
  /** The highest, shown. */
  max?: number
  /** The step, shown. */
  increment?: number
  /** shown = stored / scale. */
  scale?: number
}

/** A check box's values. */
export interface SpecValues {
  /** When ticked. */
  on: number
  /** When not. */
  off: number
}

/** One `setup(...)` call of the code-behind. */
export interface SpecSetup {
  /** The arguments as written. */
  args: string[]
  /** The parameters it names. */
  params: string[]
  /** Its range. */
  range?: SpecRange
  /** A check box's values. */
  values?: SpecValues
}

/** A control of a screen spec (specs/schema.json; only what is read here). */
export interface SpecControl {
  /** Its field name in Mission Planner. */
  name: string
  /** Its type, without the namespace. */
  type: string
  /** Its text. */
  text?: string
  /** The parameters it is bound to, every alternative. */
  params?: string[]
  /** Its range. */
  range?: SpecRange
  /** A check box's values. */
  values?: SpecValues
  /** Handlers by event. */
  events?: Record<string, string>
  /** Its cell in a TableLayoutPanel. */
  cell?: { col: number, row: number }
  /** False when it starts hidden. */
  visible?: boolean
  /** The setup calls. */
  setup?: SpecSetup[]
  /** The controls in it. */
  children?: SpecControl[]
  /** Words in place of its own (a spec override, overrides.ts): a field's label, a group's heading, a button's text. */
  label?: string
  /** The control whose text is a field's label (a spec override). */
  labelFrom?: string
}

/** A screen spec. */
export interface ScreenSpec {
  /** The screen's class name (ConfigAC_Fence). */
  name: string
  /** Its title, or null. */
  title: string | null
  /** Its controls. */
  controls: SpecControl[]
}

/** Words of a page: their message key and the spec's English text. */
export interface Words {
  /** The message key (`config.<Screen>.<control>`). */
  key: string
  /** The spec's text. */
  text: string
}

/** A section's heading. */
export interface HeadItem {
  /** Marks the item's kind. */
  kind: 'head'
  /** The group's control name. */
  id: string
  /** The heading. */
  label: Words
}

/** A parameter of the page. */
export interface ParamItem {
  /** Marks the item's kind. */
  kind: 'param'
  /** The parameter's name on this vehicle. */
  id: string
  /** The control's name in the spec. */
  control: string
  /** Its label, if the spec gives one. */
  label?: Words
  /** The range in the stored unit, where the spec says it. */
  range?: { min?: number, max?: number, increment?: number }
  /** A check box's values. */
  values?: SpecValues
  /**
   * A number in Mission Planner's designer (a MavlinkNumericUpDown): a number field here too, even where the metadata names
   * some values (MOT_SPIN_ARM's Low, Default and High would leave no room for 0.15).
   */
  numeric?: boolean
}

/** A button of the page. */
export interface PageAction {
  /** The control's name. */
  id: string
  /** Its words. */
  label: Words
}

/** A page: what it shows, in order, and its actions. */
export interface PageDescriptor {
  /** The screen's name. */
  screen: string
  /** Headings and parameters. */
  items: (HeadItem | ParamItem)[]
  /** The buttons with handlers. */
  actions: PageAction[]
}

/** What the walk carries: the screen, the vehicle's parameters, those already on the page. */
interface Walk {
  screen: string
  has: (name: string) => boolean
  seen: Set<string>
  byName: ReadonlyMap<string, SpecControl>
}

/** The containers that are sections. */
const SECTIONS = new Set(['GroupBox', 'Panel'])

/** The buttons. */
const BUTTONS = new Set(['MyButton', 'Button'])

/** A scale the code-behind writes as a call of the display units (`CurrentState.fromDistDisplayUnit(100)`). */
const UNIT_SCALE = /^\(float\)CurrentState\.from(?:Dist|Speed)DisplayUnit\((?<scale>\d+(?:\.\d+)?)\)$/u

/**
 * A control's words: an override's, else its text.
 *
 * @param control the control
 * @returns the words ('' for none)
 */
const ownWords = (control: SpecControl): string => control.label ?? control.text ?? ''

/**
 * A control's words, trimmed.
 *
 * @param control the control
 * @returns the words ('' for none)
 */
const textOf = (control: SpecControl | undefined): string => (control === undefined ? '' : ownWords(control).trim())

/**
 * The words of a control.
 *
 * @param walk the walk
 * @param control the control
 * @returns its key and text, or undefined when it has no text
 */
function wordsOf(walk: Walk, control: SpecControl | undefined): Words | undefined {
  const text = textOf(control)
  if (control === undefined) {
    return undefined
  }

  return text === '' ? undefined : { key: `config.${walk.screen}.${control.name}`, text }
}

/**
 * Whether a control is one of Mission Planner's Mavlink* controls.
 *
 * @param control the control
 * @returns true when it is
 */
const isMavlink = (control: SpecControl | undefined): boolean => control?.type.startsWith('Mavlink') === true

/**
 * How many parameters a control names.
 *
 * @param control the control
 * @returns how many
 */
const paramCount = (control: SpecControl | undefined): number => control?.params?.length ?? 0

/**
 * Whether a control is a parameter's.
 *
 * @param control the control
 * @returns true for a Mavlink* control with parameters
 */
const isParamControl = (control: SpecControl | undefined): boolean => isMavlink(control) && paramCount(control) > 0

/**
 * Whether a control is a check box.
 *
 * @param control the control
 * @returns true for a MavlinkCheckBox
 */
const isCheckBox = (control: SpecControl): boolean => control.type === 'MavlinkCheckBox'

/**
 * Whether a control is a Label.
 *
 * @param control the control
 * @returns true when it is
 */
const isLabel = (control: SpecControl | undefined): boolean => control?.type === 'Label'

/**
 * Whether a control is in column 0 of a table's row.
 *
 * @param control the control
 * @param row the row
 * @returns true when it is
 */
const startsRow = (control: SpecControl, row: number): boolean => control.cell?.row === row && control.cell.col === 0

/**
 * How many controls in a row pass a test, from one place on, going one way.
 *
 * @param siblings the controls
 * @param from the first place
 * @param way 1 forwards, -1 backwards
 * @param test the test
 * @returns how many
 */
function runOf(
  siblings: readonly SpecControl[], from: number, way: 1 | -1, test: (c: SpecControl | undefined) => boolean,
): number {
  let count = 0
  while (test(siblings[from + way * count])) {
    count += 1
  }

  return count
}

/**
 * The Label that names a control: in a table, the one in column 0 of its row. Else the Labels just before a run of parameter
 * controls name them in order, the last Labels the first controls (MP's designer often adds two Labels, then their two fields).
 *
 * @param control the control
 * @param siblings the controls beside it, in order
 * @param index its place among them
 * @returns the label, if any
 */
function labelOf(control: SpecControl, siblings: readonly SpecControl[], index: number): SpecControl | undefined {
  const { cell } = control
  if (cell !== undefined) {
    return siblings.find(s => isLabel(s) && startsRow(s, cell.row))
  }
  const place = runOf(siblings, index - 1, -1, isParamControl)
  const controls = place + runOf(siblings, index, 1, isParamControl)
  const named = Math.min(controls, runOf(siblings, index - place - 1, -1, isLabel))

  return place < named ? siblings[index - named] : undefined
}

/**
 * The scale written as a call of the display units.
 *
 * @param arg the setup call's scale argument
 * @returns its number, or undefined when it is not such a call
 */
function unitScale(arg: string | undefined): number | undefined {
  const match = UNIT_SCALE.exec(arg ?? '')

  return match?.groups === undefined ? undefined : Number(match.groups.scale)
}

/**
 * The scale of a setup call: its own, else the display-unit call's.
 *
 * @param call the call
 * @returns the scale, or undefined when it is not known
 */
export function scaleOf(call: SpecSetup): number | undefined {
  return call.range?.scale ?? unitScale(call.args[2])
}

/**
 * A range's lowest and highest, stored (none when both are 0: Mission Planner then uses the metadata's).
 *
 * @param range the range, shown
 * @param scale stored = shown × scale
 * @returns them, or nothing
 */
function boundsOf(range: SpecRange, scale: number): { min?: number, max?: number } {
  const [min, max] = [range.min, range.max].map(value => (value ?? 0) * scale) as [number, number]

  return min === 0 && max === 0 ? {} : { min, max }
}

/**
 * A range's step, stored (none when it is 0).
 *
 * @param range the range, shown
 * @param scale stored = shown × scale
 * @returns it, or nothing
 */
function stepOf(range: SpecRange, scale: number): { increment?: number } {
  const increment = (range.increment ?? 0) * scale

  return increment > 0 ? { increment } : {}
}

/**
 * A range in the stored unit.
 *
 * @param range the range, shown
 * @param scale stored = shown × scale
 * @returns what the range says, or undefined when it says nothing
 */
export function storedRange(range: SpecRange | undefined, scale: number): ParamItem['range'] {
  const out = range === undefined ? {} : { ...boundsOf(range, scale), ...stepOf(range, scale) }

  return Object.keys(out).length === 0 ? undefined : out
}

/**
 * The setup call that names a parameter.
 *
 * @param control the control
 * @param name the parameter
 * @returns the call, if any
 */
const callOf = (control: SpecControl, name: string): SpecSetup | undefined => control.setup?.find(c => c.params.includes(name))

/**
 * A setup call's range, stored, when its scale is known.
 *
 * @param call the call
 * @returns the range, if any
 */
function scaledRange(call: SpecSetup): ParamItem['range'] {
  const scale = scaleOf(call)

  return scale === undefined ? undefined : storedRange(call.range, scale)
}

/**
 * A control's own range (the designer's, or an override's), stored.
 *
 * @param control the control
 * @returns the range, if any
 */
const designerRange = (control: SpecControl): ParamItem['range'] => storedRange(control.range, control.range?.scale ?? 1)

/**
 * The range of a parameter, from the setup call that names it (or the control's own, without one).
 *
 * @param control the control
 * @param name the parameter
 * @returns the range in the stored unit, if the spec says one and its scale is known
 */
function rangeOf(control: SpecControl, name: string): ParamItem['range'] {
  const call = callOf(control, name)
  if (call === undefined) {
    return control.setup === undefined ? designerRange(control) : undefined
  }

  return scaledRange(call)
}

/**
 * A check box's values for a parameter.
 *
 * @param control the control
 * @param name the parameter
 * @returns them, or undefined for a control that is no check box
 */
function checkValuesOf(control: SpecControl, name: string): SpecValues | undefined {
  if (!isCheckBox(control)) {
    return undefined
  }

  return callOf(control, name)?.values ?? control.values
}

/**
 * The parameter a control shows: the first of its parameters the vehicle has, if it is not on the page already.
 *
 * @param walk the walk
 * @param control the control
 * @returns the parameter's name, or undefined
 */
function chosenParam(walk: Walk, control: SpecControl): string | undefined {
  const name = control.params?.find(p => walk.has(p))
  if (name === undefined || walk.seen.has(name)) {
    return undefined
  }
  walk.seen.add(name)

  return name
}

/**
 * A field's label as an override gives it: its own words, or another control's.
 *
 * @param walk the walk
 * @param control the control
 * @returns the words, or undefined without an override
 */
function overriddenLabel(walk: Walk, control: SpecControl): Words | undefined {
  if (control.label !== undefined) {
    return wordsOf(walk, control)
  }

  return control.labelFrom === undefined ? undefined : wordsOf(walk, walk.byName.get(control.labelFrom))
}

/**
 * A field's label: an override's, else the Label that names it, else a check box's own words.
 *
 * @param walk the walk
 * @param control the control
 * @param label the Label that names it, if any
 * @returns the words, if any
 */
function fieldLabel(walk: Walk, control: SpecControl, label: SpecControl | undefined): Words | undefined {
  const own = isCheckBox(control) ? wordsOf(walk, control) : undefined

  return overriddenLabel(walk, control) ?? wordsOf(walk, label) ?? own
}

/**
 * A parameter control as an item.
 *
 * @param walk the walk
 * @param control the control
 * @param label the Label that names it, if any
 * @returns the item, or none
 */
function paramItem(walk: Walk, control: SpecControl, label: SpecControl | undefined): ParamItem[] {
  const name = chosenParam(walk, control)
  if (name === undefined) {
    return []
  }
  const optional = compact<Pick<ParamItem, 'label' | 'range' | 'values' | 'numeric'>>({
    label: fieldLabel(walk, control, label), range: rangeOf(control, name), values: checkValuesOf(control, name),
    numeric: control.type === 'MavlinkNumericUpDown' ? true : undefined,
  })

  return [{ kind: 'param', id: name, control: control.name, ...optional }]
}

/**
 * A section's heading: a GroupBox's or Panel's text.
 *
 * @param walk the walk
 * @param control the container
 * @returns the words, if any
 */
const headingOf = (walk: Walk, control: SpecControl): Words | undefined => (SECTIONS.has(control.type)
  ? wordsOf(walk, control)
  : undefined)

/**
 * A container's items with its heading over them, when it is a section with a parameter.
 *
 * @param walk the walk
 * @param control the container
 * @param inner its items
 * @returns the items
 */
function sectionOf(walk: Walk, control: SpecControl, inner: PageDescriptor['items']): PageDescriptor['items'] {
  const heading = headingOf(walk, control)
  if (heading === undefined || !inner.some(item => item.kind === 'param')) {
    return inner
  }

  return [{ kind: 'head', id: control.name, label: heading }, ...inner]
}

/**
 * The items of controls, in order.
 *
 * @param walk the walk
 * @param controls the controls
 * @returns the items
 */
function itemsOf(walk: Walk, controls: readonly SpecControl[]): PageDescriptor['items'] {
  return controls.flatMap((control, index) => (isParamControl(control)
    ? paramItem(walk, control, labelOf(control, controls, index))
    : sectionOf(walk, control, itemsOf(walk, control.children ?? []))))
}

/**
 * Whether a control is an action of the page: a button with handlers, not hidden.
 *
 * @param control the control
 * @returns true when it is
 */
const isAction = (control: SpecControl): boolean => BUTTONS.has(control.type) && control.events !== undefined
  && control.visible !== false

/**
 * The buttons with handlers, in order, at any depth (hidden ones left out).
 *
 * @param walk the walk
 * @param controls the controls
 * @returns the actions
 */
function actionsOf(walk: Walk, controls: readonly SpecControl[]): PageAction[] {
  return controls.flatMap(control => {
    const words = isAction(control) ? wordsOf(walk, control) : undefined
    const own = words === undefined ? [] : [{ id: control.name, label: words }]

    return [...own, ...actionsOf(walk, control.children ?? [])]
  })
}

/**
 * Every control of a spec, at any depth, by name.
 *
 * @param controls the controls at the top
 * @returns them by name
 */
export function controlsByName(controls: readonly SpecControl[]): Map<string, SpecControl> {
  const all = (list: readonly SpecControl[]): SpecControl[] => list.flatMap(c => [c, ...all(c.children ?? [])])

  return new Map(all(controls).map(c => [c.name, c]))
}

/**
 * A screen spec as a page for a vehicle.
 *
 * @param spec the spec
 * @param has whether the vehicle has a parameter
 * @returns the page
 */
export function describePage(spec: ScreenSpec, has: (name: string) => boolean): PageDescriptor {
  const walk: Walk = { screen: spec.name, has, seen: new Set(), byName: controlsByName(spec.controls) }

  return { screen: spec.name, items: itemsOf(walk, spec.controls), actions: actionsOf(walk, spec.controls) }
}

/**
 * The parameters of a page.
 *
 * @param page the page
 * @returns its parameter items
 */
export function paramsOf(page: PageDescriptor): ParamItem[] {
  return page.items.filter((item): item is ParamItem => item.kind === 'param')
}

/**
 * Every message a spec's page can use, by key: the words of the page for a vehicle that has every parameter (none for a spec
 * that is no parameter page).
 *
 * @param spec the spec
 * @returns the messages, by key
 */
export function messagesOf(spec: ScreenSpec): Record<string, string> {
  const page = describePage(spec, () => true)
  if (paramsOf(page).length === 0) {
    return {}
  }
  const words = [
    ...page.items.flatMap(item => (item.label === undefined ? [] : [item.label])),
    ...page.actions.map(action => action.label),
  ]

  return Object.fromEntries(words.map(w => [w.key, w.text]))
}
