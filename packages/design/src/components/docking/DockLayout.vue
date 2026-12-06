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
      <div class="kit-dock-panel" :data-dock-panel="panel.id"><slot :name="panel.id" /></div>
    </template>
    <template #defaultTab="{ api }">
      <span class="kit-dock-tab" :data-dock-tab="api.id">{{ titleOf(api.id) }}</span>
    </template>
    <template #rightHeaderActions="{ activePanel }">
      <div v-if="activePanel" class="kit-dock-actions">
        <slot name="actions" :panel="activePanel.id" :out="poppedOut.includes(activePanel.id)" />
      </div>
    </template>
  </DockviewVue>
</template>

<script setup lang="ts">
// Panels that dock (dockview, with the kit's look): they are dragged by their tabs to another side, over one another, or (with
// Shift) into a box that floats over the rest; the bars between them resize them; and a panel can be put in a window of its own,
// on a second monitor. A window of its own is this page's: the panel keeps its state, and goes back to its place when the window
// is closed. A panel is never closed. Each panel is the slot with its id; the `actions` slot is drawn at the end of its tab bar.
//
// The layout is a model, kept by the caller as it is (dockview's JSON); null, or one that is not of these panels, is the default
// arrangement. The windows close with the page: that is not a change of the layout, so it is not kept.
import { type DockviewApi, type DockviewReadyEvent, DockviewVue, type SerializedDockview, themeDark } from 'dockview-vue'
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { type DockPanel, type DockResize, isLayoutOf, resized } from '../../lib/dockLayout'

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

const titleOf = (id: string): string => props.panels.find(panel => panel.id === id)?.title ?? id

/**
 * Adds a panel where the default arrangement has it.
 *
 * @param api the layout
 * @param panel the panel
 */
function place(api: DockviewApi, panel: DockPanel): void {
  const { id, title, beside } = panel
  if (beside === undefined) {
    api.addPanel({ id, title, component: id, ...LEAST })

    return
  }
  const across = beside.side === 'left' || beside.side === 'right'
  const size = across ? { initialWidth: api.width * beside.share } : { initialHeight: api.height * beside.share }
  const position = { referencePanel: beside.panel, direction: beside.side }
  api.addPanel({ id, title, component: id, position, ...size, ...LEAST })
}

/**
 * Puts the panels in the default arrangement.
 *
 * @param api the layout
 */
function arrange(api: DockviewApi): void {
  api.clear()
  props.panels.forEach(panel => place(api, panel))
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
  restore(event.api)
  dock.value = event.api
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
onMounted(() => window.addEventListener('beforeunload', close))

onBeforeUnmount(() => {
  close()
  window.removeEventListener('beforeunload', close)
})

defineExpose({ popOut, dockBack, resize, reset, poppedOut })
</script>
