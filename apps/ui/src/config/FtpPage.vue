<template>
  <section ref="page" class="ftp-page" :class="{ over: isOverDropZone }" :aria-label="title" data-screen="MavFTPUI">
    <h2 class="title">{{ title }}</h2>
    <p class="note">{{ t('ftp.help') }}</p>
    <div class="row">
      <CommandButton command="ftp.refresh" look="primary" icon-position="none" />
      <CommandButton command="ftp.download" icon-position="none" />
      <CommandButton command="ftp.upload" icon-position="none" />
      <CommandButton command="ftp.sum" icon-position="none" />
      <CommandButton command="ftp.folder.ask" icon-position="none" />
      <CommandButton command="ftp.rename.ask" icon-position="none" />
      <CommandButton command="ftp.remove" icon-position="none" />
      <CommandButton command="ftp.stop" icon-position="none" />
    </div>
    <div class="row">
      <Button v-for="root in ROOTS" :key="root" :disabled="busy" @click="open(root)">{{ root }}</Button>
      <Button :disabled="busy || path === '/'" data-testid="ftp-up" @click="open(parentOf(path))">{{ t('ftp.up') }}</Button>
      <span data-testid="ftp-path">{{ path }}</span>
    </div>
    <div class="state" role="status">
      <ProgressBar
        v-if="progress !== null" :value="progress.total > 0 ? Math.min(1, progress.bytes / progress.total) : 0"
        :label="t('ftp.transfer', { path: progress.path })"
      />
      <span v-else-if="busy">{{ t('ftp.reason.busy') }}</span>
      <span v-else-if="entries?.length === 0">{{ t('ftp.empty') }}</span>
      <span v-else-if="sum !== null" data-testid="ftp-sum">
        {{ t('ftp.sum', { path: sum.path, sum: sum.sum.toString(16).padStart(8, '0') }) }}
      </span>
    </div>
    <table v-if="entries !== null && entries.length > 0" class="files">
      <thead>
        <tr><th v-for="name in HEADS" :key="name" scope="col">{{ t(`ftp.${name}`) }}</th></tr>
      </thead>
      <tbody>
        <tr
          v-for="entry in entries" :key="entry.name" :class="{ chosen: entry.name === chosen?.name }" :data-file="entry.name"
          :aria-selected="entry.name === chosen?.name" @click="choose(entry)" @dblclick="enter(entry)"
        >
          <td>
            <button type="button" class="name" @click.stop="choose(entry)" @keydown.enter.prevent="enter(entry)">
              {{ entry.directory ? `${entry.name}/` : entry.name }}
            </button>
          </td>
          <td class="number">{{ entry.directory ? '' : sizeWords(entry.size) }}</td>
          <td>{{ timeWords(entry.time) }}</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's MAVFtp: the files on the vehicle (its logs, scripts, and ArduPilot's own). A double click, or Enter, opens a
// directory; what is chosen is copied, renamed or removed with the buttons, which are commands.
import type { FtpEntryInfo } from '@flight-deck/contract'
import { Button, ProgressBar } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { useDropZone } from '@vueuse/core'
import { useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { parentOf, within } from '../backend/ftp'
import { useTools } from '../backend/tools'

defineProps<{
  /** Its title. */
  title: string
}>()

const HEADS = ['name', 'size', 'time'] as const
const ROOTS = ['/', '@SYS', '@ROMFS', '@MISSION'] as const
const { t } = useI18n()
const run = useCommandRunner()
const { path, entries, chosen, busy, progress, dropped, sum } = useTools().ftp
const page = useTemplateRef('page')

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
  void run('ftp.choose', { name: entry.name })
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

const { isOverDropZone } = useDropZone(page, { onDrop: files => void drop(files ?? []) })
</script>

<style lang="postcss" scoped>
.over {
  outline: 2px dashed var(--color-accent);
}

.ftp-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-height: 0;
  padding: var(--space-4) var(--space-6);
  overflow: auto;

  & > * {
    flex: none;
  }
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.note {
  margin: 0;
  color: var(--color-text-muted);
}

.row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.state {
  min-height: 24px;
}

.files {
  text-align: left;
  border-collapse: collapse;

  & tr {
    height: 44px;
  }

  & .chosen {
    background: var(--color-surface-raised);
  }

  & th,
  & td {
    padding: 0 var(--space-3);
  }
}

.name {
  width: 100%;
  min-height: 44px;
  padding: 0;
  font: inherit;
  color: inherit;
  text-align: left;
  background: none;
  border: 0;
}

.number {
  text-align: right;
}
</style>
