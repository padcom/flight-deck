// Hand edits of the screen specs that survive re-extraction (specs/overrides/<Screen>.json, specs/overrides.schema.json): kept
// apart from what tools/mp-extract writes, and applied here, when the UI reads the specs, so a re-run of the extractor never
// loses them and a spec diff still shows only what changed upstream. Per control name:
// - `label`: the words shown for it (a field's label, a group's heading, a button's text), message `config.<Screen>.<control>`;
// - `labelFrom`: a field's label is another control's text (the Label MP draws beside it), with that control's message;
// - `params`: its parameters, replaced (the setup calls' ranges then no longer apply);
// - `range`: its range, replaced (shown = stored / scale; the setup calls' ranges no longer apply);
// - `hidden`: left out, with everything in it.
// A name the spec does not have is an error: a renamed control upstream must be seen, not silently unpatched.
import { type ScreenSpec, type SpecControl, type SpecRange, controlsByName } from './descriptor'

/** One control's patch. */
export interface ControlPatch {
  /** Its words. */
  label?: string
  /** The control whose text is its label. */
  labelFrom?: string
  /** Its parameters. */
  params?: string[]
  /** Its range. */
  range?: SpecRange
  /** Left out. */
  hidden?: true
}

/** A spec's overrides file. */
export interface SpecOverrides {
  /** The spec's name. */
  screen: string
  /** Patches by control name. */
  controls: Record<string, ControlPatch>
}

/**
 * A control with a patch applied (the setup calls dropped when the patch replaces what they give: params or range).
 *
 * @param control the control
 * @param patch the patch
 * @returns the patched control
 */
function patched(control: SpecControl, patch: ControlPatch): SpecControl {
  const words = { ...patch }
  delete words.hidden
  const replaces = patch.params !== undefined || patch.range !== undefined
  const base = { ...control }
  if (replaces) {
    delete base.setup
  }

  return { ...base, ...words }
}

/**
 * Controls with their patches applied, at any depth, the hidden ones left out.
 *
 * @param controls the controls
 * @param patches the patches by name
 * @returns the controls
 */
function patchAll(controls: readonly SpecControl[], patches: Readonly<Record<string, ControlPatch>>): SpecControl[] {
  return controls.filter(c => patches[c.name]?.hidden !== true).map(c => {
    const own = patches[c.name] === undefined ? c : patched(c, patches[c.name]!)

    return own.children === undefined ? own : { ...own, children: patchAll(own.children, patches) }
  })
}

/**
 * The names an overrides file patches or refers to that its spec does not have.
 *
 * @param spec the spec
 * @param overrides the overrides
 * @returns the names
 */
export function unknownControls(spec: ScreenSpec, overrides: SpecOverrides): string[] {
  const names = controlsByName(spec.controls)
  const named = Object.entries(overrides.controls)
    .flatMap(([name, patch]) => [name, ...(patch.labelFrom === undefined ? [] : [patch.labelFrom])])

  return named.filter(name => !names.has(name))
}

/**
 * A spec with its overrides applied.
 *
 * @param spec the spec
 * @param overrides its overrides, if any
 * @returns the spec as the UI uses it
 * @throws {Error} when the overrides name a control the spec does not have
 */
export function withOverrides(spec: ScreenSpec, overrides: SpecOverrides | undefined): ScreenSpec {
  if (overrides === undefined) {
    return spec
  }
  const unknown = unknownControls(spec, overrides)
  if (unknown.length > 0) {
    throw new Error(`specs/overrides/${spec.name}.json names controls ${spec.name} does not have: ${unknown.join(', ')}`)
  }

  return { ...spec, controls: patchAll(spec.controls, overrides.controls) }
}
