// @flight-deck/ui-commands: the command layer's Vue parts (docs/ELECTRON-UI.md, "Commands"), from Drone Configurator. The
// machinery (registry, invoke, palette order, recent list, keymap) is @flight-deck/commands; the catalogue is the app's, given
// through one host (`provideCommands`). Styles: `import '@flight-deck/ui-commands/styles.css'`; words: `commandMessages`.

// The host the parts share.
export { type CommandHost, type PaletteState, type RecentList, provideCommands, useCommands } from './host'

export { type PaletteToggle, createPaletteState, createRecentList, otherDialogOpen, toggleUnlessCovered } from './state'

// Running commands, and their keys.
export { type RunCommand, type RunFrom, useCommandRunner } from './useCommandRunner'

export { useCommandKeys } from './useCommandKeys'

// The registry's questions: a confirmation and an asking command's dialog.
export {
  type ArgChoices, type CommandDialogState, type CommandDialogsOptions, type DialogRequest, createCommandDialogs,
} from './dialogs'

export { type FieldProblem, type FieldValue, type FieldValues, argsOf, fieldProblems, initialFields } from './argsForm'

export { hintFor, isTypingTarget } from './keys'

// The components.
export { default as CommandButton } from './components/CommandButton.vue'

export { default as CommandKeys } from './components/CommandKeys.vue'

export { default as CommandPalette } from './components/CommandPalette.vue'

export { default as ArgsDialog } from './components/ArgsDialog.vue'

export { default as ArgsFields } from './components/ArgsFields.vue'

export { default as CommandDialogs } from './components/CommandDialogs.vue'

export { default as ConfirmDialog } from './components/ConfirmDialog.vue'

// The words.
export { commandMessages } from './i18n'
