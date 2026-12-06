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
