<template>
  <DockviewVue
    class="kit-dock"
    :theme="themeDark"
    :popout-url="popoutUrl"
    :floating-group-bounds="BOUNDS"
    default-renderer="always"
    single-tab-mode="default"
    @ready="ready"
  >
    <template v-for="panel in panels" :key="panel.id" #[`panel-${panel.id}`]>
      <div class="kit-dock-panel" :data-dock-panel="panel.id">
        <slot :name="panel.id" :visible="visible.includes(panel.id)" />
      </div>
    </template>
    <template #defaultTab="{ api }">
      <div class="kit-dock-head">
        <span class="kit-dock-tab" :data-dock-tab="api.id">{{ titleOf(api.id) }}</span>
        <!-- A press of its button is not the beginning of a drag. -->
        <span class="kit-dock-actions" @pointerdown.stop><slot name="tab" :panel="api.id" /></span>
      </div>
    </template>
    <template #rightHeaderActions="{ activePanel }">
      <div v-if="activePanel" class="kit-dock-actions">
        <slot name="bar" :panel="activePanel.id" :out="poppedOut.includes(activePanel.id)" />
      </div>
    </template>
  </DockviewVue>
</template>

<script setup lang="ts">
// Panels that dock (dockview, with the kit's look): they are dragged by their tabs to another side, over one another, or (with
// Shift) into a box that floats over the rest; the bars between them resize them; and a panel can be put in a window of its own,
// on a second monitor. A window of its own is this page's: the panel keeps its state, and goes back to its place when the window
// is closed. A panel can be closed, and shown again. Each panel is the slot with its id, told whether it is seen (not behind
// another's tab); the `tab` slot is drawn on its tab, and the `bar` slot at the end of its tab bar.
//
// The layout is a model, kept by the caller as it is (dockview's JSON); null, or one that is not of these panels, is the default
// arrangement. The windows close with the page: that is not a change of the layout, so it is not kept.
import { useEventListener } from '@vueuse/core'
import {
  type DockviewApi, type DockviewReadyEvent, DockviewVue, type IDockviewPanel, type SerializedDockview, themeDark,
} from 'dockview-vue'
import { onBeforeUnmount, ref, shallowRef } from 'vue'
import { type DockPanel, type DockPlace, type DockResize, beginning, isLayoutOf, resized } from '../../lib/dockLayout'

const props = defineProps<{
  /** The panels, in the order they are arranged by default (each beside one before it). */
  panels: readonly DockPanel[]
  /** The page a panel's own window opens: empty, of this origin. */
  popoutUrl: string
}>()

/** The layout, or null for the default arrangement. */
const layout = defineModel<object | null>('layout', { default: null })

/** The least a panel may be (px). */
const LEAST = { minimumWidth: 240, minimumHeight: 160 }

/** A floating box stays in the layout. */
const BOUNDS = 'boundedWithinViewport'

const dock = shallowRef<DockviewApi | null>(null)
const poppedOut = ref<string[]>([])
const closing = ref(false)
const visible = ref<string[]>([])

const titleOf = (id: string): string => props.panels.find(panel => panel.id === id)?.title ?? id

/**
 * The first of a panel's places that there is now: next to a panel in this window.
 *
 * @param api the layout
 * @param panel the panel
 * @returns the place, if there is one
 */
function placeOf(api: DockviewApi, panel: DockPanel): DockPlace | undefined {
  return panel.places.find(one => api.getPanel(one.panel)?.api.location.type === 'grid')
}

/**
 * Adds a panel at the first of its places there is, or at the right of them all.
 *
 * @param api the layout
 * @param panel the panel
 * @param inactive whether the tab it is put next to stays in front
 */
function place(api: DockviewApi, panel: DockPanel, inactive: boolean): void {
  const { id, title } = panel
  const at = placeOf(api, panel)
  const position = at === undefined ? { direction: 'right' as const } : { referencePanel: at.panel, direction: at.side }
  const size = at === undefined ? {} : beginning(at, api)
  api.addPanel({ id, title, component: id, inactive, position, ...size, ...LEAST })
}

/**
 * Puts the panels in the default arrangement.
 *
 * @param api the layout
 */
function arrange(api: DockviewApi): void {
  api.clear()
  props.panels.filter(panel => panel.closed !== true).forEach(panel => place(api, panel, placeOf(api, panel)?.side === 'within'))
}

/**
 * Puts the panels as the kept layout has them, or in the default arrangement when it can't be used.
 *
 * @param api the layout
 */
function restore(api: DockviewApi): void {
  if (!isLayoutOf(layout.value, props.panels.map(panel => panel.id))) {
    arrange(api)

    return
  }

  try {
    api.fromJSON(layout.value as SerializedDockview)
  } catch {
    arrange(api)
  }
}

/** Keeps the layout as it is now, unless the page is closing. */
function keep(): void {
  if (dock.value !== null && !closing.value) {
    poppedOut.value = dock.value.panels.filter(panel => panel.api.location.type === 'popout').map(panel => panel.id)
    layout.value = dock.value.toJSON()
  }
}

/** Notes which panels are seen. */
function look(): void {
  visible.value = dock.value?.panels.filter(panel => panel.api.isVisible).map(panel => panel.id) ?? []
}

/**
 * Follows whether a panel is seen.
 *
 * @param panel the panel
 */
function follow(panel: IDockviewPanel): void {
  panel.api.onDidVisibilityChange(look)
  look()
}

/** Keeps the layout a last time: the page is closing, and the panels' windows with it. */
function close(): void {
  keep()
  closing.value = true
}

/**
 * Starts the layout.
 *
 * @param event dockview's, with its API
 */
function ready(event: DockviewReadyEvent): void {
  dock.value = event.api
  event.api.onDidAddPanel(follow)
  event.api.onDidRemovePanel(look)
  restore(event.api)
  look()
  event.api.onDidLayoutChange(keep)
}

/**
 * Puts a panel in a window of its own.
 *
 * @param id the panel
 * @returns whether it is in one now
 */
async function popOut(id: string): Promise<boolean> {
  const panel = dock.value?.getPanel(id)
  const opened = panel !== undefined && await dock.value!.addPopoutGroup(panel)
  keep()

  return opened
}

/**
 * Shows a panel: in front of those it shares its place with, and put in one when it was closed.
 *
 * @param id the panel
 */
function show(id: string): void {
  const panel = props.panels.find(one => one.id === id)
  if (dock.value === null || panel === undefined) {
    return
  }
  const open = dock.value.getPanel(id)
  if (open === undefined) {
    place(dock.value, panel, false)
  } else {
    open.api.setActive()
  }
}

/**
 * Closes a panel.
 *
 * @param id the panel
 */
function shut(id: string): void {
  dock.value?.getPanel(id)?.api.close()
}

/**
 * Puts a panel back from its own window, by closing it.
 *
 * @param id the panel
 */
function dockBack(id: string): void {
  const panel = dock.value?.getPanel(id)
  if (panel?.api.location.type === 'popout') {
    panel.api.getWindow().close()
  }
}

/**
 * Makes a panel larger or smaller.
 *
 * @param id the panel
 * @param change how
 */
function resize(id: string, change: DockResize): void {
  const group = dock.value?.getPanel(id)?.group
  group?.api.setSize(resized(group.api, change))
}

/** Puts every panel back in the default arrangement. */
function reset(): void {
  if (dock.value !== null) {
    arrange(dock.value)
  }
}

// Before any window of a panel opens: dockview closes them as the page closes, which must come after this.
useEventListener('beforeunload', close)
onBeforeUnmount(close)

defineExpose({ show, close: shut, popOut, dockBack, resize, reset, poppedOut })
</script>
