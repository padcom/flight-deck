// @flight-deck/design: Drone Configurator's look and feel, Flight Deck's own from here on. The styles are a separate entry
// (`import '@flight-deck/design/styles.css'`), the kit's words are `kitMessages` (merge them into the app's `en` catalog).

// Tokens for canvas code, and the contrast measure the token tests use.
export { COLOR, CONTROL_HEIGHT, FONT, FONT_SIZE, HUD, LAYOUT, RADIUS, SPACE } from './tokens/tokens'

export { contrast, luminance } from './tokens/contrast'

// Icons.
export { default as Icon } from './icons/Icon.vue'

export { ICONS, type IconName } from './icons/icons'

// Controls.
export { default as Button } from './components/controls/Button.vue'

export { default as Checkbox } from './components/controls/Checkbox.vue'

export { default as EnumField } from './components/controls/EnumField.vue'

export { default as SegmentedControl } from './components/controls/SegmentedControl.vue'

export { default as Select } from './components/controls/Select.vue'

export { default as Tabs } from './components/controls/Tabs.vue'

export { default as NumberInput } from './components/controls/NumberInput.vue'

export { default as TextInput } from './components/controls/TextInput.vue'

export { default as Toggle } from './components/controls/Toggle.vue'

// Surfaces.
export { default as Badge } from './components/surfaces/Badge.vue'

export { default as Banner } from './components/surfaces/Banner.vue'

export { default as DropPanel } from './components/surfaces/DropPanel.vue'

export { default as EmptyState } from './components/surfaces/EmptyState.vue'

export { default as PageSplit } from './components/surfaces/PageSplit.vue'

export { default as Pane } from './components/surfaces/Pane.vue'

export { default as Panel } from './components/surfaces/Panel.vue'

export { default as ProgressBar } from './components/surfaces/ProgressBar.vue'

export { default as SectionLabel } from './components/surfaces/SectionLabel.vue'

export { default as SearchNav } from './components/surfaces/SearchNav.vue'

export { type NavNode, type NavRow, navRows } from './lib/navTree'

export { default as SectionNav } from './components/surfaces/SectionNav.vue'

export { default as SplitPane } from './components/surfaces/SplitPane.vue'

export { default as StatCell } from './components/surfaces/StatCell.vue'

// Docking.
export { default as DockLayout } from './components/docking/DockLayout.vue'

export { DOCK_RESIZES, type DockPanel, type DockResize } from './lib/dockLayout'

// Overlays.
export { default as ContextMenu } from './components/overlays/ContextMenu.vue'

export { default as Dialog } from './components/overlays/Dialog.vue'

export { default as Menu } from './components/overlays/Menu.vue'

export { default as Popover } from './components/overlays/Popover.vue'

export { default as ToastHost } from './components/overlays/ToastHost.vue'

export { default as Tooltip } from './components/overlays/Tooltip.vue'

// Data.
export { default as DataTable } from './components/data/DataTable.vue'

export type { CellRender, EditorRender } from './components/data/DataTableRow.vue'

// Safety confirmations.
export { default as HoldButton } from './components/safety/HoldButton.vue'

export { default as SecondPress } from './components/safety/SecondPress.vue'

export { default as TickUnlock } from './components/safety/TickUnlock.vue'

export { HOLD_MS, IGNORE_MS, SECOND_PRESS_MS } from './lib/safety'

// Toasts.
export {
  BRIEF_MS,
  type Clock,
  DEDUPE_MS,
  type DismissReason,
  ERROR_SHOW_MS,
  type Hold,
  MAX_VISIBLE,
  SHOW_MS,
  type Severity,
  type Toast,
  type ToastInput,
  type ToastPatch,
  type ToastProgress,
  type Toasts,
  createToasts,
  useToasts,
} from './composables/toasts'

// A requestAnimationFrame loop for a component (the frame path's drawing).
export { useFrameLoop } from './composables/frameLoop'

// The helpers the components are made of, for screens that build on them.
export {
  type AriaSort,
  type Cell,
  type Column,
  type Direction,
  type Sort,
  ROW_PX,
  compareValues,
  filterRows,
  nextSort,
  sortRows,
} from './lib/dataTable'

export { type EnumOption, moved, nameOf } from './lib/enumField'

export { isPlainKey } from './lib/keys'

export { type MenuItem, edge, rowsPerPage, step } from './lib/menuKeys'

export { type Point, belowLeftOf, placed } from './lib/contextPlace'

export { plainNumber } from './lib/plainNumber'

export { type RowWindow, type Viewport, movedRow, pageRows, scrollToRow, windowOf } from './lib/rowWindow'

// The kit's words.
export { kitMessages } from './i18n'
