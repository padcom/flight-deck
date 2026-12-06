// What InitializeComponent builds: the components, their properties, where each is added, the resources applied to
// them, their tooltips, items and event handlers. Each statement shape has a handler; a statement no handler
// recognises becomes a warning, never silently dropped.
import type { Cell } from './resx.ts'
import type { Expr, Statement, Unparsed } from './syntax.ts'
import { stringLiteral } from './values.ts'

/** The name of the screen itself (`this`) among the components. */
export const ROOT = '$this'

/** A warning about the source, with its line. */
export interface Warning {
  /** What kind it is: `unparsed`, `unrecognised-statement`, `missing-resource`… */
  readonly kind: string
  /** The file it is about. */
  readonly file: string
  /** Its line in that file (0 when it is about the whole file). */
  readonly line: number
  /** What is wrong, with the statement's text. */
  readonly message: string
}

/** A component that InitializeComponent creates, or the screen itself. */
export interface Component {
  /** Its field name (`$this` for the screen). */
  readonly name: string
  /** Its type, as written (`System.Windows.Forms.Label`). */
  readonly type: string
  /** The properties the designer assigns, by property path (`Text`, `Font.Bold`). */
  readonly props: Map<string, Expr>
  /** The prefix of its resources (`resources.ApplyResources(this.x, "x")`), or null. */
  resourceKey: string | null
  /** The component it is added to (its parent), or null. */
  parent: string | null
  /** The part of the parent it is added to (`Panel1` of a SplitContainer), or null. */
  slot: string | null
  /** Its cell in a TableLayoutPanel parent, as far as the designer says. */
  cell: Partial<Cell> | null
  /** Its tooltip expression, or null. */
  tooltip: Expr | null
  /** The items added to it (a combo box's options). */
  readonly items: Expr[]
  /** Its event handlers, by event name. */
  readonly events: Map<string, string>
}

/** What InitializeComponent builds. */
export interface DesignerModel {
  /** The components by name, the screen (`$this`) first, then in creation order. */
  readonly components: Map<string, Component>
  /** Local variables declared (resource managers, cell styles), whose own statements are ignored. */
  readonly locals: Set<string>
  /** Warnings about statements. */
  readonly warnings: Warning[]
}

/** Handles one statement shape: true when it recognised the statement. */
type Handler = (statement: Statement, model: DesignerModel) => boolean

/** Handles a method call on a component path: true when it recognised the call. */
type CallHandler = (path: readonly string[], args: readonly Expr[], model: DesignerModel) => boolean

/** A method call: the path it is called on (after `this.`), the method and the arguments. */
interface Invocation {
  readonly path: readonly string[]
  readonly method: string
  readonly args: readonly Expr[]
}

/** Calls that only matter to the layout engine. */
const LAYOUT_CALLS = ['SuspendLayout', 'ResumeLayout', 'PerformLayout', 'BeginInit', 'EndInit', 'BeginUpdate', 'EndUpdate']

/** Collections whose additions are layout or data binding, not content. */
const IGNORED_COLLECTIONS = new Set(['RowStyles', 'ColumnStyles', 'DataBindings', 'AutoCompleteCustomSource', 'Images'])

/**
 * A new component.
 *
 * @param name its name
 * @param type its type
 * @returns the component
 */
export function newComponent(name: string, type: string): Component {
  return {
    name, type, props: new Map(), resourceKey: null, parent: null, slot: null, cell: null, tooltip: null, items: [],
    events: new Map(),
  }
}

/**
 * An expression without the casts around it.
 *
 * @param expr the expression
 * @returns the expression cast
 */
function uncast(expr: Expr | undefined): Expr | undefined {
  return expr?.kind === 'cast' ? uncast(expr.expr) : expr
}

/**
 * The path after `this.` of a name, through casts (`((ISupportInitialize)(this.x))` is `x`).
 *
 * @param expr the expression
 * @returns the path ([] for `this`), or null when it isn't on `this`
 */
export function thisPath(expr: Expr | undefined): string[] | null {
  const inner = uncast(expr)

  return inner?.kind === 'name' && inner.parts[0] === 'this' ? inner.parts.slice(1) : null
}

/**
 * The only name of a one-part path.
 *
 * @param path the path
 * @returns its name, or null when it hasn't exactly one part
 */
function singleName(path: readonly string[]): string | null {
  return path.length === 1 ? String(path[0]) : null
}

/**
 * The component a path starts with: the named one, or the screen when the path doesn't start with a component.
 *
 * @param model the model
 * @param path the path after `this.`
 * @returns the component and the rest of the path
 */
function owner(model: DesignerModel, path: readonly string[]): { component: Component, rest: string[] } {
  const named = model.components.get(String(path[0]))

  if (named === undefined) {
    return { component: model.components.get(ROOT) as Component, rest: [...path] }
  }

  return { component: named, rest: path.slice(1) }
}

/**
 * The value of a number literal.
 *
 * @param expr the expression, if any
 * @returns the number, or undefined when it isn't a number literal
 */
function numberLiteral(expr: Expr | undefined): number | undefined {
  return expr?.kind === 'literal' && typeof expr.value === 'number' ? expr.value : undefined
}

/**
 * `Type name = value;`: a local (the resource manager, a cell style). Its later statements are ignored.
 *
 * @param statement the statement
 * @param model the model
 * @returns true when it is a local declaration
 */
function local(statement: Statement, model: DesignerModel): boolean {
  if (statement.kind !== 'local') {
    return false
  }
  model.locals.add(statement.name)

  return true
}

/**
 * Tells whether an expression is a member of a local (`cellStyle1.BackColor`).
 *
 * @param target the expression
 * @param model the model
 * @returns true when it is
 */
function isOnLocal(target: Expr, model: DesignerModel): boolean {
  return target.kind === 'name' && target.parts.length > 1 && model.locals.has(String(target.parts[0]))
}

/**
 * An assignment to a member of a local: `cellStyle1.BackColor = ...;`.
 *
 * @param statement the statement
 * @param model the model
 * @returns true when it is one
 */
function onLocal(statement: Statement, model: DesignerModel): boolean {
  return statement.kind === 'assign' && isOnLocal(statement.target, model)
}

/**
 * The path after `this.` that an assignment assigns to, and its value.
 *
 * @param statement the statement
 * @param op the assignment operator
 * @returns the path and the value, or null when the statement isn't such an assignment to `this.…`
 */
function assignment(statement: Statement, op: string): { path: string[], value: Expr } | null {
  if (statement.kind !== 'assign' || statement.op !== op) {
    return null
  }
  const path = thisPath(statement.target)

  return path === null ? null : { path, value: statement.value }
}

/**
 * The component a statement `this.x = new T(...);` creates.
 *
 * @param statement the statement
 * @returns the component, or null when the statement doesn't create one
 */
function createdComponent(statement: Statement): Component | null {
  const assigned = assignment(statement, '=')
  if (assigned === null || assigned.value.kind !== 'new') {
    return null
  }
  const name = singleName(assigned.path)

  return name === null ? null : newComponent(name, assigned.value.type)
}

/**
 * `this.x = new T(...);`: a component.
 *
 * @param statement the statement
 * @param model the model
 * @returns true when it creates a component
 */
function creation(statement: Statement, model: DesignerModel): boolean {
  const created = createdComponent(statement)
  if (created === null || model.components.has(created.name)) {
    return false
  }
  model.components.set(created.name, created)

  return true
}

/**
 * `this.x.Prop = value;`, `this.x.Prop.Sub = value;`, `this.Prop = value;`: a property.
 *
 * @param statement the statement
 * @param model the model
 * @returns true when it sets a property
 */
function property(statement: Statement, model: DesignerModel): boolean {
  const assigned = assignment(statement, '=')
  if (assigned === null) {
    return false
  }
  const { component, rest } = owner(model, assigned.path)
  if (rest.length === 0) {
    return false
  }
  component.props.set(rest.join('.'), assigned.value)

  return true
}

/**
 * The method an event handler expression names: `new System.EventHandler(this.m)` or `this.m`.
 *
 * @param expr the expression
 * @returns the method's name, or null
 */
function handlerName(expr: Expr): string | null {
  const target = expr.kind === 'new' && expr.args.length === 1 ? expr.args[0] : expr
  const path = thisPath(target)

  return path === null ? null : singleName(path)
}

/**
 * Records an event handler.
 *
 * @param model the model
 * @param path the event's path after `this.` (`x.Click`, or `Load` for the screen)
 * @param handler the handler's name
 * @returns true when the path names an event of a component
 */
function addEvent(model: DesignerModel, path: readonly string[], handler: string): boolean {
  const { component, rest } = owner(model, path)
  const event = singleName(rest)
  if (event === null) {
    return false
  }
  component.events.set(event, handler)

  return true
}

/**
 * `this.x.Click += new System.EventHandler(this.handler);`: an event handler.
 *
 * @param statement the statement
 * @param model the model
 * @returns true when it adds an event handler
 */
function eventHandler(statement: Statement, model: DesignerModel): boolean {
  const assigned = assignment(statement, '+=')
  const handler = assigned === null ? null : handlerName(assigned.value)

  return handler !== null && assigned !== null && addEvent(model, assigned.path, handler)
}

/**
 * A component named by an argument (`this.y`), when it is one.
 *
 * @param model the model
 * @param arg the argument
 * @returns the component, or undefined
 */
function componentArgument(model: DesignerModel, arg: Expr | undefined): Component | undefined {
  const path = thisPath(arg)
  const name = path === null ? null : singleName(path)

  return name === null ? undefined : model.components.get(name)
}

/**
 * The items of an array creation, `new T[] { a, b }`.
 *
 * @param expr the expression
 * @returns its items, or null when it isn't an array creation
 */
function arrayItems(expr: Expr | undefined): readonly Expr[] | null {
  return expr?.kind === 'new' && expr.items !== null ? expr.items : null
}

/**
 * The arguments of `Add(a, b)` or the items of `AddRange(new T[] { a, b })`.
 *
 * @param args the call's arguments
 * @returns the items added
 */
function addedItems(args: readonly Expr[]): readonly Expr[] {
  const items = args.length === 1 ? arrayItems(args[0]) : null

  return items ?? args
}

/**
 * The column and row of `Controls.Add(this.y, col, row)`.
 *
 * @param args the arguments
 * @returns the cell, or null when the call has no literal cell
 */
function addedCell(args: readonly Expr[]): Partial<Cell> | null {
  if (args.length !== 3) {
    return null
  }
  const [col, row] = args.slice(1).map(numberLiteral)

  return col === undefined || row === undefined ? null : { col, row }
}

/**
 * Makes a component a child of another.
 *
 * @param child the child
 * @param parent the parent's name
 * @param slot the part of the parent, if any
 * @param cell its cell, if the call gave one
 */
function adopt(child: Component, parent: string, slot: string | null, cell: Partial<Cell> | null): void {
  child.parent = parent
  child.slot = slot
  child.cell = cell === null ? child.cell : { ...child.cell, ...cell }
}

/**
 * Adds components to a parent: `this.p.Controls.Add(this.y[, col, row])`, `Columns.AddRange(...)`.
 *
 * @param parent the parent
 * @param slot the part of the parent, if any
 * @param args the arguments
 * @param model the model
 * @returns true when every item added is a component
 */
function addChildren(parent: Component, slot: string | null, args: readonly Expr[], model: DesignerModel): boolean {
  const cell = addedCell(args)
  const children = (cell === null ? addedItems(args) : args.slice(0, 1)).map(arg => componentArgument(model, arg))
  if (children.length === 0 || children.includes(undefined)) {
    return false
  }
  (children as Component[]).forEach(child => {
    adopt(child, parent.name, slot, cell)
  })

  return true
}

/**
 * Adds items to a list: `this.x.Items.AddRange(new object[] {...})`.
 *
 * @param component the list
 * @param args the arguments
 * @returns true when there were any
 */
function addItems(component: Component, args: readonly Expr[]): boolean {
  component.items.push(...addedItems(args))

  return args.length > 0
}

/**
 * Adds to a collection of a component: child components (`Controls`, `Columns`, `Panel1.Controls`), or a list's items.
 *
 * @param path the collection's path (`x.Controls`, `x.Items`)
 * @param args the arguments
 * @param model the model
 * @returns true when it recognised the call
 */
function addToCollection(path: readonly string[], args: readonly Expr[], model: DesignerModel): boolean {
  const { component, rest } = owner(model, path.slice(0, -1))
  if (addChildren(component, rest.length > 0 ? rest.join('.') : null, args, model)) {
    return true
  }

  return path.at(-1) === 'Items' && addItems(component, args)
}

/**
 * `this.x.Items.Add(...)`, `this.x.Items.AddRange(new object[] {...})`, `this.x.Controls.Add(...)`.
 *
 * @param path the collection's path
 * @param args the arguments
 * @param model the model
 * @returns true when it recognised the call
 */
function addCall(path: readonly string[], args: readonly Expr[], model: DesignerModel): boolean {
  return IGNORED_COLLECTIONS.has(String(path.at(-1))) || addToCollection(path, args, model)
}

/**
 * The component `resources.ApplyResources(this.x, ...)` applies to.
 *
 * @param path the receiver's path
 * @param args the arguments
 * @param model the model
 * @returns the component (the screen for `this`), or undefined
 */
function resourceTarget(path: readonly string[], args: readonly Expr[], model: DesignerModel): Component | undefined {
  const target = path.join('.') === 'resources' ? thisPath(args[0]) : null
  if (target === null) {
    return undefined
  }

  return target.length === 0 ? model.components.get(ROOT) : componentArgument(model, args[0])
}

/**
 * `resources.ApplyResources(this.x, "key");`.
 *
 * @param path the receiver's path
 * @param args the arguments
 * @param model the model
 * @returns true when it recognised the call
 */
function applyResources(path: readonly string[], args: readonly Expr[], model: DesignerModel): boolean {
  const component = resourceTarget(path, args, model)
  const key = stringLiteral(args[1])
  if (component === undefined || key === undefined) {
    return false
  }
  component.resourceKey = key

  return true
}

/**
 * `this.toolTip1.SetToolTip(this.x, text);`.
 *
 * @param _path the tooltip's path
 * @param args the arguments
 * @param model the model
 * @returns true when it recognised the call
 */
function setToolTip(_path: readonly string[], args: readonly Expr[], model: DesignerModel): boolean {
  const target = componentArgument(model, args[0])
  const [, text] = args
  if (target === undefined || text === undefined) {
    return false
  }
  target.tooltip = text

  return true
}

/**
 * A cell setter: `this.table.SetRow(this.x, 2)`, `SetColumnSpan(this.x, 2)`…
 *
 * @param field the cell's field it sets
 * @returns the handler
 */
function cellSetter(field: keyof Cell): CallHandler {
  return (_path, args, model) => {
    const target = componentArgument(model, args[0])
    const value = numberLiteral(args[1])
    if (target === undefined || value === undefined) {
      return false
    }
    target.cell = { ...target.cell, [field]: value }

    return true
  }
}

const CALLS = new Map<string, CallHandler>([
  ...LAYOUT_CALLS.map(method => [method, () => true] as const),
  ['Add', addCall],
  ['AddRange', addCall],
  ['ApplyResources', applyResources],
  ['SetToolTip', setToolTip],
  ['SetRow', cellSetter('row')],
  ['SetColumn', cellSetter('col')],
  ['SetRowSpan', cellSetter('rowSpan')],
  ['SetColumnSpan', cellSetter('colSpan')],
])

/**
 * The receiver and method of a dotted callee: `this.x.Controls.Add` is (`x.Controls`, `Add`); `resources.X` is
 * (`resources`, `X`).
 *
 * @param parts the callee's parts
 * @returns the path and the method, or null for a bare method
 */
function nameTarget(parts: readonly string[]): { path: readonly string[], method: string } | null {
  const path = parts[0] === 'this' ? parts.slice(1, -1) : parts.slice(0, -1)

  return parts.length > 1 ? { path, method: String(parts.at(-1)) } : null
}

/**
 * The receiver path and the method of a call; a call on a cast (`((ISupportInitialize)(this.x)).BeginInit`) is
 * (`x`, `BeginInit`).
 *
 * @param callee the call's callee
 * @returns the path and the method, or null
 */
function callTarget(callee: Expr): { path: readonly string[], method: string } | null {
  if (callee.kind === 'member') {
    return { path: thisPath(callee.object) ?? [], method: callee.name }
  }

  return callee.kind === 'name' ? nameTarget(callee.parts) : null
}

/**
 * The method call a statement is.
 *
 * @param statement the statement
 * @returns the call, or null when the statement isn't a call
 */
function invocation(statement: Statement): Invocation | null {
  if (statement.kind !== 'expr' || statement.expr.kind !== 'call') {
    return null
  }
  const target = callTarget(statement.expr.callee)

  return target === null ? null : { ...target, args: statement.expr.args }
}

/**
 * A method call: layout calls are ignored, the others go to their handlers.
 *
 * @param statement the statement
 * @param model the model
 * @returns true when it recognised the call
 */
function call(statement: Statement, model: DesignerModel): boolean {
  const target = invocation(statement)
  const handler = target === null ? undefined : CALLS.get(target.method)

  return handler !== undefined && target !== null && handler(target.path, target.args, model)
}

/**
 * The path of an assignment's target when it is a bare component (`groupBox1.Enabled`).
 *
 * @param target the target
 * @param model the model
 * @returns its parts, or null when it isn't a bare component
 */
function bareComponentPath(target: Expr, model: DesignerModel): readonly string[] | null {
  return target.kind === 'name' && model.components.has(String(target.parts[0])) ? target.parts : null
}

/**
 * The statement with a bare field as its target (`groupBox1.Enabled = false;`) written as `this.groupBox1…`.
 *
 * @param statement the statement
 * @param model the model
 * @returns the statement, its target on `this` when it was a bare component
 */
function onThis(statement: Statement, model: DesignerModel): Statement {
  const parts = statement.kind === 'assign' ? bareComponentPath(statement.target, model) : null

  return parts === null ? statement : { ...statement, target: { kind: 'name', parts: ['this', ...parts] } } as Statement
}

const HANDLERS: Handler[] = [local, onLocal, creation, eventHandler, property, call]

/**
 * Applies a statement to the model, or warns about it.
 *
 * @param each the statement
 * @param model the model
 * @param file the Designer file's name
 */
function apply(each: Statement | Unparsed, model: DesignerModel, file: string): void {
  if (each.kind === 'unparsed') {
    model.warnings.push({ kind: 'unparsed', file, line: each.line, message: `${each.reason}: ${each.text}` })

    return
  }
  const statement = onThis(each, model)
  if (!HANDLERS.some(handler => handler(statement, model))) {
    model.warnings.push({ kind: 'unrecognised-statement', file, line: statement.line, message: statement.text })
  }
}

/**
 * Builds the model of InitializeComponent from its statements.
 *
 * @param statements the statements
 * @param file the Designer file's name, for warnings
 * @returns the model
 */
export function buildModel(statements: readonly (Statement | Unparsed)[], file: string): DesignerModel {
  const model: DesignerModel = { components: new Map([[ROOT, newComponent(ROOT, '')]]), locals: new Set(), warnings: [] }
  statements.forEach(statement => {
    apply(statement, model, file)
  })

  return model
}
