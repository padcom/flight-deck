// A screen spec from a Designer file, its neutral .resx and its code-behind: the control tree in tab/visual order,
// with the texts, tooltips, parameters, ranges, items and event handlers a generator needs, and none of the layout
// noise (sizes, locations, fonts, margins, colours, anchors).
import { type Component, type DesignerModel, ROOT, type Warning, buildModel } from './model.ts'
import { type Cell, type ResxEntry, entryValue, layoutCells, readResx } from './resx.ts'
import { type CheckValues, type Range, type SetupCall, setupCalls } from './setup.ts'
import { designerStatements } from './statements.ts'
import type { Expr, Statement, Unparsed } from './syntax.ts'
import { type Value, evaluate, resourceKey } from './values.ts'

/** A setup call as a spec keeps it. */
export interface SetupSpec {
  /** The arguments, as written. */
  args: string[]
  /** The parameter names among them. */
  params: string[]
  /** The range their literals give. */
  range?: Range
  /** A check box's values. */
  values?: CheckValues
}

/** A control in a spec. */
export interface ControlSpec {
  /** Its field name in Mission Planner. */
  name: string
  /** Its type, without the namespace (`Label`, `MavlinkComboBox`). */
  type: string
  /** Its text (a label's, a button's, a check box's caption). */
  text?: string
  /** Its tooltip. */
  tooltip?: string
  /** The parameters it is bound to, from its setup calls (all alternatives) and its designer ParamName. */
  params?: string[]
  /** Its range, when every setup call agrees on one (min and max left out when both are 0: MP then uses metadata). */
  range?: Range
  /** A check box's on and off values. */
  values?: CheckValues
  /** A list's items. */
  items?: Value[]
  /** Its event handlers, by event (`click`). */
  events?: Record<string, string>
  /** Its cell in a TableLayoutPanel. */
  cell?: Partial<Cell>
  /** The part of its parent it is in (`Panel1` of a SplitContainer). */
  slot?: string
  /** How it docks (`Fill`, `Top`…), when it does. */
  dock?: string
  /** False when it starts hidden. */
  visible?: boolean
  /** The application resource its image is (`frames_plus`), when it shows one from `Properties.Resources`. */
  image?: string
  /** Each setup call in the code-behind: more than one when the code chooses between alternatives. */
  setup?: SetupSpec[]
  /** The controls in it, in order. */
  children?: ControlSpec[]
}

/** A non-visual component, or a control never added to the screen. */
export interface ComponentSpec {
  /** Its field name. */
  name: string
  /** Its type, without the namespace. */
  type: string
  /** Its event handlers, by event. */
  events?: Record<string, string>
}

/** A screen spec. */
export interface ScreenSpec {
  /** The JSON Schema, relative to the spec. */
  $schema: string
  /** Where in Mission Planner the screen comes from. */
  source: { path: string, commit: string }
  /** The screen's class name. */
  name: string
  /** Its title (`$this.Text`), or null. */
  title: string | null
  /** Its own event handlers (`load`). */
  events?: Record<string, string>
  /** The controls on it, in order. */
  controls: ControlSpec[]
  /** Its non-visual components (tooltips, timers) and controls never added to it. */
  components: ComponentSpec[]
  /** What the extractor could not read. */
  warnings: Warning[]
}

/** The files of a screen. */
export interface ScreenSources {
  /** The screen's path in Mission Planner, without extension (`GCSViews/ConfigurationView/ConfigAC_Fence`). */
  readonly path: string
  /** Mission Planner's commit. */
  readonly commit: string
  /** The text of X.Designer.cs. */
  readonly designer: string
  /** The text of X.resx, or null when there is none. */
  readonly resx: string | null
  /** The text of X.cs, or null when there is none. */
  readonly code: string | null
  /** The path of the schema, relative to the spec. */
  readonly schema: string
}

/** An object whose optional fields may also be given as undefined. */
type Loose<T> = { [K in keyof T]: T[K] | undefined }

/** What a spec is built from. */
interface Context {
  readonly model: DesignerModel
  readonly resources: Map<string, ResxEntry>
  readonly setups: Map<string, SetupCall[]>
  readonly cells: Map<string, Cell>
  readonly warnings: Warning[]
  readonly designerFile: string
}

/** The designer properties a range falls back on, for a control with no setup call. */
const DESIGNER_RANGE = [['min', 'Minimum'], ['max', 'Maximum'], ['increment', 'Increment']] as const

/** Where a control without a cell, TabIndex or location sorts. */
const LAST = Number.MAX_SAFE_INTEGER

/**
 * Compares strings by their UTF-16 code units: the same order on every machine and locale.
 *
 * @param a one string
 * @param b the other
 * @returns negative, zero or positive
 */
export function ordinal(a: string, b: string): number {
  if (a === b) {
    return 0
  }

  return a < b ? -1 : 1
}

/**
 * The type's name without its namespace.
 *
 * @param type the type
 * @returns the short name
 */
export function shortType(type: string): string {
  return String(type.split('.').at(-1))
}

/**
 * The screen's name: the last part of its path.
 *
 * @param path the path
 * @returns the name
 */
function screenName(path: string): string {
  return String(path.split('/').at(-1))
}

/**
 * Drops the undefined fields of an object, keeping the order of the others.
 *
 * @param object the object
 * @returns the object without them
 */
function defined<T extends object>(object: Loose<T>): T {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined)) as T
}

/**
 * Looks up a string resource, warning when it is missing.
 *
 * @param context the context
 * @param key the key
 * @returns the string, or undefined
 */
function stringResource(context: Context, key: string): string | undefined {
  const entry = context.resources.get(key)
  if (entry === undefined) {
    const message = `resources.GetString("${key}") is not in the .resx`
    context.warnings.push({ kind: 'missing-resource', file: context.designerFile, line: 0, message })
  }

  return entry?.value
}

/**
 * Evaluates an expression with the screen's resources.
 *
 * @param context the context
 * @param expr the expression
 * @returns its value, or undefined
 */
function valueOf(context: Context, expr: Expr): Value | undefined {
  return evaluate(expr, key => stringResource(context, key))
}

/**
 * A property of a component: assigned in the designer, else from its resources.
 *
 * @param context the context
 * @param component the component
 * @param name the property
 * @returns its value, or undefined when it has none
 */
function propertyOf(context: Context, component: Component, name: string): Value | undefined {
  const assigned = component.props.get(name)
  if (assigned !== undefined) {
    return valueOf(context, assigned)
  }
  const entry = component.resourceKey === null ? undefined : context.resources.get(`${component.resourceKey}.${name}`)

  return entry === undefined ? undefined : entryValue(entry)
}

/**
 * A text: a non-empty string.
 *
 * @param value the value
 * @returns the text, or undefined
 */
function nonEmpty(value: Value | undefined): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

/**
 * A string property.
 *
 * @param context the context
 * @param component the component
 * @param name the property
 * @returns the text, or undefined when it has none or it is empty
 */
function textOf(context: Context, component: Component, name: string): string | undefined {
  return nonEmpty(propertyOf(context, component, name))
}

/**
 * A component's tooltip: from `SetToolTip`, else from its `.ToolTip` resource.
 *
 * @param context the context
 * @param component the component
 * @returns the tooltip, or undefined
 */
function tooltipOf(context: Context, component: Component): string | undefined {
  return nonEmpty(component.tooltip === null ? propertyOf(context, component, 'ToolTip') : valueOf(context, component.tooltip))
}

/**
 * Sorts an object's keys.
 *
 * @param entries the entries
 * @returns the object, or undefined when there are no entries
 */
function sortedObject<T>(entries: readonly (readonly [string, T])[]): Record<string, T> | undefined {
  return entries.length === 0 ? undefined : Object.fromEntries(entries.toSorted(([a], [b]) => ordinal(a, b)))
}

/**
 * A component's cell: the designer's, completed by the parent's `LayoutSettings`.
 *
 * @param context the context
 * @param component the component
 * @returns the cell, with spans only when more than 1
 */
function cellOf(context: Context, component: Component): Partial<Cell> | undefined {
  const merged = { ...context.cells.get(component.name), ...component.cell }

  return sortedObject(Object.entries(merged).filter(([key, value]) => !key.endsWith('Span') || value > 1))
}

/**
 * Event handlers as a spec writes them: events in lower camel case, sorted.
 *
 * @param events the handlers by event
 * @returns them, or undefined when there are none
 */
function eventsOf(events: Map<string, string>): Record<string, string> | undefined {
  return sortedObject([...events].map(([name, handler]) => [name.charAt(0).toLowerCase() + name.slice(1), handler] as const))
}

/**
 * Tells whether a range's min and max are both 0 (MP then takes them from the parameter's metadata).
 *
 * @param range the range
 * @returns true when they are
 */
function hasZeroBounds(range: Range): boolean {
  return range.min === 0 && range.max === 0
}

/**
 * A range without min and max when both are 0.
 *
 * @param range the range, if any
 * @returns the range, or undefined when nothing is left
 */
function withoutZeroBounds(range: Range | undefined): Range | undefined {
  if (range === undefined || !hasZeroBounds(range)) {
    return range
  }
  const rest = Object.entries(range).filter(([key]) => key !== 'min' && key !== 'max')

  return rest.length === 0 ? undefined : Object.fromEntries(rest)
}

/**
 * The range every setup call agrees on.
 *
 * @param calls the setup calls
 * @returns the range, or undefined when they disagree or give none
 */
function agreedRange(calls: readonly SetupCall[]): Range | undefined {
  const ranges = new Set(calls.map(call => JSON.stringify(call.range)))

  return ranges.size === 1 ? withoutZeroBounds(calls[0]?.range) : undefined
}

/**
 * The designer's Minimum, Maximum and Increment (a NumericUpDown, a progress bar).
 *
 * @param context the context
 * @param component the component
 * @returns the range, or undefined when it has none
 */
function designerRange(context: Context, component: Component): Range | undefined {
  const entries = DESIGNER_RANGE.map(([key, name]) => [key, propertyOf(context, component, name)] as const)
    .filter(([, value]) => typeof value === 'number')

  return entries.length === 0 ? undefined : Object.fromEntries(entries) as Range
}

/**
 * A control's range: the one its setup calls agree on, else the designer's.
 *
 * @param context the context
 * @param component the component
 * @param calls its setup calls
 * @returns the range, or undefined
 */
function rangeOf(context: Context, component: Component, calls: readonly SetupCall[]): Range | undefined {
  return calls.length > 0 ? agreedRange(calls) : designerRange(context, component)
}

/**
 * The parameters a control is bound to: those of its setup calls, then its designer ParamName.
 *
 * @param context the context
 * @param component the component
 * @param calls its setup calls
 * @returns them, or undefined when there are none
 */
function paramsOf(context: Context, component: Component, calls: readonly SetupCall[]): string[] | undefined {
  const designer = nonEmpty(propertyOf(context, component, 'ParamName'))
  const params = new Set([...calls.flatMap(call => call.params), ...designer === undefined ? [] : [designer]])

  return params.size === 0 ? undefined : [...params]
}

/**
 * A list's items, with their resources.
 *
 * @param context the context
 * @param component the list
 * @returns the items, or undefined when there are none
 */
function itemsOf(context: Context, component: Component): Value[] | undefined {
  const items = component.items.map(item => valueOf(context, item) ?? resourceKey(item) ?? null)

  return items.length === 0 ? undefined : items
}

/**
 * A check box's values, when it has one setup call that gives them.
 *
 * @param calls its setup calls
 * @returns the values, or undefined
 */
function valuesOf(calls: readonly SetupCall[]): CheckValues | undefined {
  return calls.length === 1 ? calls[0]?.values : undefined
}

/**
 * How a control docks, unless it doesn't.
 *
 * @param context the context
 * @param component the control
 * @returns the dock style, or undefined
 */
function dockOf(context: Context, component: Component): string | undefined {
  const dock = textOf(context, component, 'Dock')

  return dock === 'None' ? undefined : dock
}

/**
 * False when a control starts hidden.
 *
 * @param context the context
 * @param component the control
 * @returns false, or undefined when it is visible
 */
function visibleOf(context: Context, component: Component): false | undefined {
  return propertyOf(context, component, 'Visible') === false ? false : undefined
}

/**
 * The application resource a control shows (`global::MissionPlanner.Properties.Resources.frames_plus`).
 *
 * @param context the context
 * @param component the control
 * @returns the resource's name, or undefined
 */
function imageOf(context: Context, component: Component): string | undefined {
  return textOf(context, component, 'Image') ?? textOf(context, component, 'BackgroundImage')
}

/**
 * The setup calls as a spec keeps them (without their lines, so a spec changes only when a call does).
 *
 * @param calls the calls
 * @returns them, or undefined when there are none
 */
function setupSpecs(calls: readonly SetupCall[]): SetupSpec[] | undefined {
  const specs = calls.map(call => defined<SetupSpec>({
    args: [...call.args], params: [...call.params], range: call.range, values: call.values,
  }))

  return specs.length === 0 ? undefined : specs
}

/**
 * The fields of a control that come from properties, resources and setup calls.
 *
 * @param context the context
 * @param component the component
 * @returns the fields, undefined where it has none
 */
function describedFields(context: Context, component: Component): Loose<Omit<ControlSpec, 'name' | 'type' | 'children'>> {
  const calls = context.setups.get(component.name) ?? []

  return {
    text: textOf(context, component, 'Text'),
    tooltip: tooltipOf(context, component),
    params: paramsOf(context, component, calls),
    range: rangeOf(context, component, calls),
    values: valuesOf(calls),
    items: itemsOf(context, component),
    events: eventsOf(component.events),
    cell: cellOf(context, component),
    slot: component.slot ?? undefined,
    dock: dockOf(context, component),
    visible: visibleOf(context, component),
    image: imageOf(context, component),
    setup: setupSpecs(calls),
  }
}

/**
 * A number, or where a missing one sorts.
 *
 * @param value the value
 * @returns the number, or LAST
 */
function numberOrLast(value: unknown): number {
  return typeof value === 'number' ? value : LAST
}

/**
 * The sort key of a control among its siblings: its cell (row, column), else its TabIndex, else its location (y, x).
 *
 * @param context the context
 * @param component the control
 * @returns the key
 */
function orderKey(context: Context, component: Component): number[] {
  const cell = cellOf(context, component) ?? {}
  const location = propertyOf(context, component, 'Location')
  const [x, y] = Array.isArray(location) ? location : []

  return [cell.row, cell.col, propertyOf(context, component, 'TabIndex'), y, x].map(numberOrLast)
}

/**
 * Compares two sort keys.
 *
 * @param a one key
 * @param b the other
 * @returns negative, zero or positive
 */
function compareKeys(a: readonly number[], b: readonly number[]): number {
  const at = a.findIndex((value, index) => value !== b[index])

  return at === -1 ? 0 : Number(a[at]) - Number(b[at])
}

/**
 * The children of a component, in order.
 *
 * @param context the context
 * @param parent the parent's name
 * @returns the children
 */
function childrenOf(context: Context, parent: string): Component[] {
  const children = [...context.model.components.values()].filter(component => component.parent === parent)
  const keys = new Map(children.map(child => [child.name, orderKey(context, child)]))

  return children.toSorted((a, b) => compareKeys(keys.get(a.name) ?? [], keys.get(b.name) ?? []) || ordinal(a.name, b.name))
}

/**
 * A control's spec, with its children.
 *
 * @param context the context
 * @param component the control
 * @returns the spec
 */
function controlSpec(context: Context, component: Component): ControlSpec {
  const children = childrenOf(context, component.name).map(child => controlSpec(context, child))
  const fields = describedFields(context, component)

  return defined<ControlSpec>({
    name: component.name, type: shortType(component.type), ...fields, children: children.length === 0 ? undefined : children,
  })
}

/**
 * The names of controls and of all their descendants.
 *
 * @param controls the controls
 * @returns the names
 */
function namesIn(controls: readonly ControlSpec[]): string[] {
  return controls.flatMap(control => [control.name, ...namesIn(control.children ?? [])])
}

/**
 * The cells of every TableLayoutPanel's `LayoutSettings` resource.
 *
 * @param resources the resources
 * @returns the cells by control name
 */
function resourceCells(resources: Map<string, ResxEntry>): Map<string, Cell> {
  const settings = [...resources].filter(([key]) => key.endsWith('.LayoutSettings'))

  return new Map(settings.flatMap(([, entry]) => [...layoutCells(entry.value)]))
}

/**
 * The short type of a designer component.
 *
 * @param model the model
 * @param name the component's name
 * @returns the type, or undefined when there is no such component
 */
function shortTypeOf(model: DesignerModel, name: string): string | undefined {
  const component = name === ROOT ? undefined : model.components.get(name)

  return component === undefined ? undefined : shortType(component.type)
}

/**
 * Groups setup calls by control.
 *
 * @param calls the calls
 * @returns them by control, in order
 */
function byControl(calls: readonly SetupCall[]): Map<string, SetupCall[]> {
  const grouped = new Map<string, SetupCall[]>()
  calls.forEach(call => {
    grouped.set(call.control, [...grouped.get(call.control) ?? [], call])
  })

  return grouped
}

/**
 * The setup calls of the code-behind, by control, with warnings for calls on things that aren't controls.
 *
 * @param sources the screen's files
 * @param model the designer model
 * @param warnings where warnings go
 * @returns the calls by control
 */
function codeBehindSetups(sources: ScreenSources, model: DesignerModel, warnings: Warning[]): Map<string, SetupCall[]> {
  const found = setupCalls(sources.code ?? '', name => shortTypeOf(model, name))
  const file = `${screenName(sources.path)}.cs`
  found.unknown.forEach(({ name, line }) => {
    warnings.push({ kind: 'setup-unknown-control', file, line, message: `${name}.setup(...) is not on a designer control` })
  })

  return byControl(found.calls)
}

/**
 * Warnings about a screen's files: no InitializeComponent, no neutral .resx.
 *
 * @param sources the screen's files
 * @param statements the Designer's statements, or null
 * @returns the warnings
 */
function fileWarnings(sources: ScreenSources, statements: readonly (Statement | Unparsed)[] | null): Warning[] {
  const name = screenName(sources.path)

  return [
    ...statements === null
      ? [{ kind: 'no-initialize-component', file: `${name}.Designer.cs`, line: 0, message: 'no InitializeComponent()' }]
      : [],
    ...sources.resx === null ? [{ kind: 'missing-resx', file: `${name}.resx`, line: 0, message: 'no neutral .resx' }] : [],
  ]
}

/**
 * Builds the context of a screen: its designer model, resources and setup calls.
 *
 * @param sources the screen's files
 * @returns the context
 */
function contextOf(sources: ScreenSources): Context {
  const designerFile = `${screenName(sources.path)}.Designer.cs`
  const statements = designerStatements(sources.designer)
  const model = buildModel(statements ?? [], designerFile)
  const warnings = [...model.warnings, ...fileWarnings(sources, statements)]
  const resources = readResx(sources.resx ?? '')

  const setups = codeBehindSetups(sources, model, warnings)

  return { model, resources, setups, cells: resourceCells(resources), warnings, designerFile }
}

/**
 * Removes repeated warnings, and sorts them by file and line.
 *
 * @param warnings the warnings
 * @returns them without repeats
 */
function dedupe(warnings: readonly Warning[]): Warning[] {
  const key = (warning: Warning): string => [warning.file, String(warning.line).padStart(6, '0'), warning.kind, warning.message]
    .join('\u0000')
  const unique = new Map(warnings.map(warning => [key(warning), warning]))

  return [...unique].toSorted(([a], [b]) => ordinal(a, b)).map(([, warning]) => warning)
}

/**
 * The screen's components that aren't on it: non-visual ones (tooltips, timers) and controls never added.
 *
 * @param context the context
 * @param controls the controls on it
 * @returns them, by name
 */
function otherComponents(context: Context, controls: readonly ControlSpec[]): ComponentSpec[] {
  const reachable = new Set([ROOT, ...namesIn(controls)])

  return [...context.model.components.values()]
    .filter(component => !reachable.has(component.name) && component.type !== 'System.ComponentModel.Container')
    .map(component => defined<ComponentSpec>({
      name: component.name, type: shortType(component.type), events: eventsOf(component.events),
    }))
    .toSorted((a, b) => ordinal(a.name, b.name))
}

/**
 * Builds a screen's spec.
 *
 * @param sources the screen's files
 * @returns the spec
 */
export function screenSpec(sources: ScreenSources): ScreenSpec {
  const context = contextOf(sources)
  const root = context.model.components.get(ROOT) as Component
  const controls = childrenOf(context, ROOT).map(child => controlSpec(context, child))
  const components = otherComponents(context, controls)
  const title = textOf(context, { ...root, resourceKey: root.resourceKey ?? ROOT }, 'Text') ?? null

  return defined<ScreenSpec>({
    $schema: sources.schema,
    source: { path: sources.path, commit: sources.commit },
    name: screenName(sources.path),
    title,
    events: eventsOf(root.events),
    controls,
    components,
    warnings: dedupe(context.warnings),
  })
}
