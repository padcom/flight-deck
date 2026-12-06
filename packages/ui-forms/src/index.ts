// @flight-deck/ui-forms: the parameter forms, from Drone Configurator's fields. The fields are given their parameter's facts (the
// vehicle's value, the draft, the write), its metadata (@flight-deck/param-metadata) and its type, and say what the person did by
// events: no store, no backend (the app wires them to the contract). The choice from names is the design kit's EnumField.
// Styles: `import '@flight-deck/ui-forms/styles.css'` (after the design's); words: `formMessages`, under `forms.`.

// The components.
export { default as BitField } from './components/BitField.vue'

export { default as FieldStatusLine } from './components/FieldStatusLine.vue'

export { default as NumberField } from './components/NumberField.vue'

export { default as PanelField } from './components/PanelField.vue'

export { default as PanelForm } from './components/PanelForm.vue'

export { default as ParamField } from './components/ParamField.vue'

export { default as TruthValue } from './components/TruthValue.vue'

// The full parameter list (Mission Planner's Full Parameter List, from Drone Configurator's components/params): the list, its
// search, groups and filters, the detail of a parameter with its description, the changes to write, and the files (save, load
// and review, compare). Given the parameters, their metadata and facts by props; what the person does is said by events.
export { default as Marked } from './components/params/Marked.vue'

export { default as ModifiedFilter } from './components/params/ModifiedFilter.vue'

export { default as ParamCompare } from './components/params/ParamCompare.vue'

export type { CompareWith } from './components/params/ParamCompare.vue'

export { default as ParamDescription } from './components/params/ParamDescription.vue'

export { default as ParamEditor } from './components/params/ParamEditor.vue'

export { default as ParamFilter } from './components/params/ParamFilter.vue'

export { default as ParamFilters } from './components/params/ParamFilters.vue'

export { default as ParamGroups } from './components/params/ParamGroups.vue'

export { default as ParamTable } from './components/params/ParamTable.vue'

export { default as ParamView } from './components/params/ParamView.vue'

export { default as SnapshotImport } from './components/params/SnapshotImport.vue'

export { default as SnapshotToolbar } from './components/params/SnapshotToolbar.vue'

export { default as StagedChanges } from './components/params/StagedChanges.vue'

// The words of the parameter list and of what param-metadata says in codes, for an app's own messages (toasts, a palette).
export { type ListCounts, type ListState, listStatusText } from './lib/paramListText'

export { type Translate, noteText, otherVehicleText, problemText, reasonText, warningText } from './lib/paramWords'

export { type StagedChange, changesOf } from './lib/stagedChanges'

// The rows of a PanelForm.
export {
  type ButtonRow,
  type CheckRow,
  type EnumRow,
  type FormRow,
  type FormValue,
  type InfoRow,
  type ParamRow,
  type SliderRow,
  type TextOnlyRow,
  type TextRow,
} from './lib/panelForm'

// The words.
export { formMessages } from './i18n'
