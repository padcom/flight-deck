// What a command is (docs/ELECTRON-UI.md, "Commands"): everything the user can do is a command with an id, and the one way
// to perform it is `invoke(id, args)`. A command knows its label, its typed arguments, whether it may run now (and if not,
// why), whether it is dangerous, how popular it is, and what it does. Nothing here draws anything or knows Vue: the palette,
// buttons, menus and keys list commands and call `invoke`.

/** One argument of a command: its type and what a dialog needs to ask for it (docs/ELECTRON-UI.md, "a pair"). */
export type ArgSpec = ArgType & {
  /** Only asked for while another argument has one of some values (nothing: always). */
  when?: { arg: string, is: readonly (string | number | boolean)[] }
}

/** The types of arguments. */
type ArgType
  = | { type: 'number', labelKey: string, unit?: string, min?: number, max?: number, integer?: boolean, optional?: boolean }
    | { type: 'string', labelKey: string, pattern?: string, optional?: boolean }
    | { type: 'boolean', labelKey: string, optional?: boolean }
    | { type: 'enum', labelKey: string, options: readonly { value: string | number, labelKey: string }[], optional?: boolean }

/** A command's arguments by name. */
export type ArgsSchema = Readonly<Record<string, ArgSpec>>

/** The values of a command's arguments. */
export type Args = Readonly<Record<string, string | number | boolean>>

/** Whether a command may run now: it may, or it may not, for a reason that is a message of the interface. */
export type Availability
  = | { enabled: true }
    | { enabled: false, reasonKey: string, reasonParams?: Record<string, unknown> }

/** The availability of a command that may run. */
export const ENABLED: Availability = { enabled: true }

/**
 * The availability of a command that may not run.
 *
 * @param reasonKey the message that says why
 * @param reasonParams its parameters
 * @returns the availability
 */
export function disabled(reasonKey: string, reasonParams?: Record<string, unknown>): Availability {
  return reasonParams === undefined ? { enabled: false, reasonKey } : { enabled: false, reasonKey, reasonParams }
}

/** What to ask before a dangerous command runs: the kit's safety confirmation renders it. */
export interface Confirmation {
  /** The question's title. */
  titleKey: string
  /** What will happen. */
  bodyKey: string
  /** The parameters of both messages. */
  params?: Record<string, unknown>
  /** Whether the kit's hold-to-confirm is used instead of a plain button. */
  hold?: boolean
}

/** Where a key binding applies: everywhere, or in a screen or pane (the most specific scope wins). */
export type Scope = string

/** The scope of a binding that applies everywhere. */
export const GLOBAL: Scope = 'global'

/** One thing the user can ask for, in a context `C` the application defines (the backend client, the router, …). */
export interface Command<C> {
  /** Unique and stable, dotted: `params.write-modified`, `nav.config.extended-tuning`, `vehicle.mode`. */
  readonly id: string
  /** The message that names it. */
  readonly labelKey: string
  /** The message that names its group (Navigate, Vehicle, Parameters). */
  readonly groupKey: string
  /** The message of a shorter name for buttons, when the label is too long for one. */
  readonly buttonLabelKey?: string
  /** The name of its icon in the design kit's set, if it has one. */
  readonly icon?: string
  /** Where it leads, for a command that goes to a screen: a button bound to it is a real link. */
  readonly href?: string
  /** Messages with more words to find it by. */
  readonly keywordKeys?: readonly string[]
  /** The message its asking dialog begins with, when the arguments alone don't say what it is for. */
  readonly helpKey?: string
  /** Its arguments; none when it takes none. */
  readonly args?: ArgsSchema
  /** True for a command that does something that must be meant: it confirms, and is never promoted by recent use. */
  readonly dangerous?: boolean
  /** How widely used it is, set by us (0 … 100, higher first in the palette); commands of equal weight sort by label. */
  readonly weight?: number
  /** False for a command the palette does not list (one that needs arguments it can't know); it still runs by its id. */
  readonly listed?: boolean
  /** Its default key bindings (`Ctrl+Shift+P`), each in a scope (default global), optionally with fixed arguments. */
  readonly keys?: readonly KeyDefault[]
  /** Palette entries with fixed arguments (one per flight mode): each is listed as its own row. */
  entries?(ctx: C): readonly Entry[]
  /** Whether it is the current one (the screen being shown): a button bound to it is marked so. */
  isActive?(ctx: C): boolean
  /** Whether it may run now with these arguments, and if not, why. */
  isEnabled(ctx: C, args: Args): Availability
  /** What to ask before it runs; null (or no method) when nothing needs asking. Dangerous commands should have one. */
  confirmation?(ctx: C, args: Args): Confirmation | null
  /** Does it. What it returns is passed back to the caller of `invoke`. */
  run(ctx: C, args: Args): Promise<unknown> | unknown
}

/** A command's default key binding. */
export interface KeyDefault {
  /** The keys (`Ctrl+Shift+P`, `F5`). */
  chord: string
  /** Where it applies (default everywhere). */
  scope?: Scope
  /** Fixed arguments the key runs the command with. */
  args?: Args
}

/** A row of the palette: a command with fixed arguments and the label of the row. */
export interface Entry {
  /** The command's id. */
  id: string
  /** Its arguments. */
  args: Args
  /** The row's label, shown as it is (a parameter's name, a mode's name). */
  label: string
  /** A line under the label (a parameter's description). */
  detail?: string
  /** Whether the user starred what it names (a parameter). */
  starred?: boolean
}

/** How a call to `invoke` ended. */
export type InvokeResult
  = | { status: 'done', value: unknown }
    | { status: 'disabled', reasonKey: string, reasonParams?: Record<string, unknown> }
    | { status: 'invalid', errors: string[] }
    | { status: 'cancelled' }
    | { status: 'failed', error: unknown }
    | { status: 'unknown' }
