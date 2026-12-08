<template>
  <section ref="page" class="ftp-page" :class="{ over: isOverDropZone }" :aria-label="title" data-screen="MavFTPUI">
    <SplitPane v-model="split" class="panes" :label="t('ftp.resize')">
      <template #first><FtpTree :folders="folders" :path="path" :busy="busy" @open="open" /></template>
      <template #second>
        <ContextMenu :label="t('ftp.menu')" :items="menu" class="files-menu" @select="id => run(id)">
          <div class="files-list" data-testid="ftp-list" @mousedown.self="chosen = null">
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
                  v-for="entry in shown" :key="entry.name" :class="{ chosen: entry.name === chosen?.name }"
                  :data-file="entry.name" :aria-selected="entry.name === chosen?.name"
                  @mousedown="choose(entry)" @dblclick="enter(entry)"
                >
                  <td>
                    <button type="button" class="name" @focus="choose(entry)" @keydown.enter.prevent="enter(entry)">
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
// Mission Planner's MAVFtp: the files on the vehicle (its logs, scripts, and ArduPilot's own). The tree of
// its directories is at the left, what is in the one chosen at the right; a double click, or Enter, opens a directory, and the
// menu of the right button copies, renames or deletes what is chosen. Files dropped on the page are copied to the vehicle.
import type { FtpEntryInfo } from '@flight-deck/contract'
import { ContextMenu, Icon, ProgressBar, SplitPane } from '@flight-deck/design'
import { CommandButton, useCommandRunner, useCommands } from '@flight-deck/ui-commands'
import { useDropZone, whenever } from '@vueuse/core'
import { computed, ref, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { within } from '../backend/ftp'
import { useParams } from '../backend/params'
import { useTools } from '../backend/tools'
import { useVehicle } from '../backend/vehicle'
import FtpTree from './FtpTree.vue'
import { COLUMNS, type Column, type Order, pressed, sorted } from './ftpList'

defineProps<{
  /** Its title. */
  title: string
}>()

/** The menu, as Mission Planner has it. */
const MENU = ['ftp.download', 'ftp.upload', 'ftp.remove', 'ftp.rename.ask', 'ftp.folder.ask', 'ftp.sum'] as const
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
const menu = computed(() => MENU.map(id => ({
  id, label: t(`cmd.${id.replace('.ask', '')}Button`), danger: id === 'ftp.remove',
  disabled: host.registry.get(id)?.isEnabled(host.context(), {}).enabled !== true,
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
 * Chooses something.
 *
 * @param entry it
 */
function choose(entry: FtpEntryInfo): void {
  chosen.value = entry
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
 * Opens a directory; a file is only chosen.
 *
 * @param entry it
 */
function enter(entry: FtpEntryInfo): void {
  if (entry.directory) {
    open(within(path.value, entry.name))
  } else {
    choose(entry)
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
