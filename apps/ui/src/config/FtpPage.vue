<template>
  <section ref="page" class="ftp-page" :class="{ over: isOverDropZone }" :aria-label="title" data-screen="MavFTPUI">
    <SplitPane v-model="split" class="panes" :label="t('ftp.resize')">
      <template #first><FtpTree :folders="folders" :path="path" :busy="busy" @open="open" /></template>
      <template #second>
        <ContextMenu :label="t('ftp.menu')" :items="menu" class="files-menu" @select="select">
          <div class="files-list" tabindex="-1" data-testid="ftp-list" @mousedown.self="chosen = []" @keydown="keys">
            <table class="files">
              <thead>
                <tr>
                  <th v-for="column in COLUMNS" :key="column" scope="col" :aria-sort="sortOf(column)">
                    <button type="button" class="head" @click="order = pressed(order, column)">
                      {{ t(`ftp.${column}`) }}
                      <Icon v-if="order.column === column" :name="order.down ? 'chevron-down' : 'chevron-up'" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="entry in shown" :key="entry.name" :class="{ chosen: chosen.includes(entry) }"
                  :data-file="entry.name" :aria-selected="chosen.includes(entry)"
                  @mousedown="event => press(event, entry)" @dblclick="enter(entry)"
                >
                  <td>
                    <input
                      v-if="renaming?.name === entry.name" v-model="renaming.to" class="kit-input rename" type="text"
                      :aria-label="t('cmd.ftp.nameArg')" data-testid="ftp-rename" @vue:mounted="typing"
                      @mousedown.stop @dblclick.stop @keydown.stop @keydown.enter="rename" @keydown.esc="renaming = null"
                      @blur="rename"
                    >
                    <button
                      v-else type="button" class="name" @focus="event => focused(event, entry)"
                      @keydown.enter.prevent="enter(entry)"
                    >
                      <Icon :name="entry.directory ? 'folder' : 'file'" /><span>{{ entry.name }}</span>
                    </button>
                  </td>
                  <td>{{ t(entry.directory ? 'ftp.folder' : 'ftp.file') }}</td>
                  <td>{{ entry.directory ? '' : sizeWords(entry.size) }}</td>
                  <td>{{ timeWords(entry.time) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </ContextMenu>
      </template>
    </SplitPane>
    <div class="state" role="status">
      <span v-if="progress !== null">{{ t('ftp.transfer', { path: progress.path }) }}</span>
      <span v-else-if="busy">{{ t('ftp.reason.busy') }}</span>
      <span v-else-if="sum !== null" data-testid="ftp-sum">
        {{ t('ftp.sum', { path: sum.path, sum: sum.sum.toString(16).padStart(8, '0') }) }}
      </span>
      <span v-else-if="entries?.length === 0">{{ t('ftp.empty') }}</span>
      <span v-else-if="entries !== null">{{ t('ftp.ready') }}</span>
      <ProgressBar
        v-if="progress !== null" class="progress" :label="t('ftp.transfer', { path: progress.path })"
        :value="progress.total > 0 ? Math.min(1, progress.bytes / progress.total) : 0"
      />
      <CommandButton v-if="busy" command="ftp.stop" icon-position="none" />
    </div>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's MAVFtp: the files on the vehicle (its logs, scripts, and ArduPilot's own). The tree of its directories is at
// the left, what is in the one chosen at the right; a double click, or Enter, opens a directory, and the menu of the right button
// copies, renames or deletes what is chosen: several with Ctrl (Command on a Mac) or Shift. Files dropped on the page are copied
// to the vehicle.
import type { FtpEntryInfo } from '@flight-deck/contract'
import { ContextMenu, Icon, ProgressBar, SplitPane } from '@flight-deck/design'
import { CommandButton, useCommandRunner, useCommands } from '@flight-deck/ui-commands'
import { useDropZone, whenever } from '@vueuse/core'
import { type VNode, computed, nextTick, ref, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { within } from '../backend/ftp'
import { useParams } from '../backend/params'
import { useTools } from '../backend/tools'
import { useVehicle } from '../backend/vehicle'
import FtpTree from './FtpTree.vue'
import { COLUMNS, type Column, type Order, choosing, pressed, sorted } from './ftpList'

defineProps<{
  /** Its title. */
  title: string
}>()

/** The menu, as Mission Planner has it. */
const MENU = ['ftp.download', 'ftp.upload', 'ftp.remove', 'ftp.rename', 'ftp.folder.ask', 'ftp.sum'] as const
const { t } = useI18n()
const run = useCommandRunner()
const host = useCommands()
const { link } = useVehicle()
const params = useParams()
const { path, entries, folders, chosen, busy, progress, dropped, sum } = useTools().ftp
const page = useTemplateRef('page')
const split = ref(24)
const order = ref<Order>({ column: 'name', down: false })
const shown = computed(() => sorted(entries.value ?? [], order.value))
const able = (id: string): boolean => host.registry.get(id)?.isEnabled(host.context(), {}).enabled === true
const menu = computed(() => MENU.map(id => ({
  id, label: t(`cmd.${id.replace('.ask', '')}Button`), danger: id === 'ftp.remove',
  disabled: !able(id),
})))

/**
 * How a column is sorted, for a screen reader.
 *
 * @param column the column
 * @returns how, or undefined for not
 */
function sortOf(column: Column): 'ascending' | 'descending' | undefined {
  const { down } = order.value

  return order.value.column === column ? (down ? 'descending' : 'ascending') : undefined
}

/**
 * Shows a directory.
 *
 * @param directory the directory
 */
function open(directory: string): void {
  void run('ftp.open', { path: directory })
}

/**
 * Whether the key that adds to what is chosen is held: Ctrl, or Command on a Mac.
 *
 * @param event a press or a key
 * @returns true when it is
 */
function adds(event: MouseEvent | KeyboardEvent): boolean {
  return host.mac === true ? event.metaKey : event.ctrlKey
}

/**
 * Chooses what is pressed, or adds it to what is.
 *
 * @param event the press
 * @param entry it
 */
function press(event: MouseEvent, entry: FtpEntryInfo): void {
  // (Ctrl and a click are the right button's on a Mac)
  const menuAsked = event.button === 2 || (host.mac === true && event.ctrlKey)
  chosen.value = choosing(shown.value, chosen.value, entry, { add: adds(event), range: event.shiftKey, menu: menuAsked })
}

/**
 * Chooses what the keyboard goes to.
 *
 * @param event the focus
 * @param entry it
 */
function focused(event: FocusEvent, entry: FtpEntryInfo): void {
  const byKeyboard = (event.target as HTMLElement).matches(':focus-visible')
  if (byKeyboard && !chosen.value.includes(entry)) {
    chosen.value = [entry]
  }
}

/** What is being renamed in the list, and what is typed for it; null for nothing. */
const renaming = ref<{ name: string, to: string } | null>(null)

/**
 * Has the name that is to be changed typed over.
 *
 * @param node its field
 */
async function typing(node: VNode): Promise<void> {
  // (v-model gives the field its name only after this)
  await nextTick()
  const field = node.el as HTMLInputElement
  field.focus()
  field.select()
}

/** Has the one chosen renamed in the list, when it can be. */
function beginRename(): void {
  const [entry] = chosen.value
  if (entry !== undefined && able('ftp.rename')) {
    renaming.value = { name: entry.name, to: entry.name }
  }
}

/** Renames as it was typed. (What was renamed is chosen for that: a press elsewhere, which ends it, chose another.) */
function rename(): void {
  const now = renaming.value
  renaming.value = null

  if (now !== null && !['', now.name].includes(now.to.trim())) {
    chosen.value = shown.value.filter(entry => entry.name === now.name)
    void run('ftp.rename', { name: now.to.trim() })
  }
}

/**
 * Does what is chosen in the menu.
 *
 * @param id the command
 */
function select(id: string): void {
  if (id === 'ftp.rename') {
    beginRename()
  } else {
    void run(id)
  }
}

/** What the keys do in the list. */
const KEYS: Readonly<Record<string, () => void>> = {
  'Delete': () => void run('ftp.remove'),
  'add a': () => {
    chosen.value = shown.value
  },
}

/**
 * A key in the list.
 *
 * @param event the key
 */
function keys(event: KeyboardEvent): void {
  const work = KEYS[`${adds(event) ? 'add ' : ''}${event.key}`]
  if (work !== undefined) {
    event.preventDefault()
    work()
  }
}

/**
 * Copies files that were dropped on the page to the vehicle.
 *
 * @param files the files
 */
async function drop(files: readonly File[]): Promise<void> {
  dropped.value = await Promise.all(files.map(async file => (
    { name: file.name, data: new Uint8Array(await file.arrayBuffer()) }
  )))
  await run('ftp.drop')
}

/**
 * Opens a directory.
 *
 * @param entry it
 */
function enter(entry: FtpEntryInfo): void {
  if (entry.directory) {
    open(within(path.value, entry.name))
  }
}

/**
 * A size in words.
 *
 * @param bytes the size
 * @returns the words
 */
function sizeWords(bytes: number): string {
  return bytes < 1024 ? t('ftp.bytes', { n: bytes }) : t('ftp.kilobytes', { n: (bytes / 1024).toFixed(1) })
}

/**
 * A time in words.
 *
 * @param time the time (seconds since 1970), or null for none
 * @returns the words
 */
function timeWords(time: number | null): string {
  return time === null || time === 0 ? '' : new Date(time * 1000).toLocaleString('en-GB')
}

// The card is listed as soon as it can be: not while the parameters are downloaded, which takes file transfers too.
const listable = computed(() => link.value.kind === 'connected' && params.state.value.kind !== 'downloading')
whenever(() => listable.value && entries.value === null, () => open(path.value), { immediate: true })

const { isOverDropZone } = useDropZone(page, { onDrop: files => void drop(files ?? []) })
</script>

<style lang="postcss" scoped>
.over {
  outline: 2px dashed var(--color-accent);
}

.ftp-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.panes {
  flex: 1;
  min-height: 0;
}

.files-menu,
.files-list {
  height: 100%;
}

.files-list {
  overflow: auto;
  outline: none;
}

.files {
  width: 100%;
  font-size: var(--font-size-sm);
  text-align: left;
  border-collapse: collapse;

  & th {
    position: sticky;
    top: 0;
    padding: 0;
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-border-strong);
  }

  & th:first-child {
    width: 50%;
  }

  & td {
    padding: 0 var(--space-3);
    white-space: nowrap;
  }

  & tbody tr {
    user-select: none;
  }

  & tbody tr:hover,
  & .chosen {
    background: var(--color-surface-raised);
  }
}

.head,
.name {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  width: 100%;
  min-height: 28px;
  padding: 0;
  font: inherit;
  color: inherit;
  text-align: left;
  background: none;
  border: 0;
}

.head {
  min-height: 32px;
  padding: 0 var(--space-3);
  font-weight: 600;
}

.rename {
  width: 100%;
  min-height: 28px;
  padding: 0 var(--space-2);
  font-size: var(--font-size-sm);
}

.state {
  display: flex;
  flex: none;
  gap: var(--space-4);
  align-items: center;
  min-height: 48px;
  padding: 0 var(--space-3);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
  border-top: 1px solid var(--color-border-strong);
}

.progress {
  flex: none;
  width: 160px;
}
</style>
