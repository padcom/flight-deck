<template>
  <ul class="tree" role="tree" :aria-label="t('ftp.folders')">
    <li
      v-for="row in rows" :key="row.path" role="treeitem" class="row" :class="{ chosen: row.path === path }"
      :aria-selected="row.path === path" :aria-level="row.depth + 1" :aria-expanded="row.open ?? undefined"
      :style="{ '--depth': row.depth }" :data-folder="row.path"
    >
      <button
        type="button" class="fold" tabindex="-1" aria-hidden="true" :class="{ none: row.open === null }" @click="fold(row)"
      >
        <Icon :name="row.open === true ? 'chevron-down' : 'chevron-right'" />
      </button>
      <button
        type="button" class="name" :disabled="busy" @click="emit('open', row.path)"
        @keydown.left.prevent="row.open === true && fold(row)" @keydown.right.prevent="row.open === false && fold(row)"
      >
        <Icon name="folder" /><span>{{ row.name }}</span>
      </button>
    </li>
  </ul>
</template>

<script setup lang="ts">
// The tree of the vehicle's directories, at the left of MAVFtp. A click shows a directory; the arrow (or the Left and Right keys)
// folds what is in it.
import { Icon } from '@flight-deck/design'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Folders } from '../backend/ftp'
import { type TreeRow, treeRows } from './ftpList'

const props = defineProps<{
  /** The directories that were listed. */
  folders: Folders
  /** The one shown. */
  path: string
  /** Whether something is being done. */
  busy: boolean
}>()

const emit = defineEmits<{
  /** A directory was chosen: its path. */
  open: [path: string]
}>()

const { t } = useI18n()
const folded = ref(new Set<string>())
const rows = computed(() => treeRows({ folders: props.folders, folded: folded.value }))

/**
 * Folds a directory, or unfolds it.
 *
 * @param row its row
 */
function fold(row: TreeRow): void {
  if (row.open === true) {
    folded.value.add(row.path)
  } else {
    folded.value.delete(row.path)
  }
}
</script>

<style lang="postcss" scoped>
.tree {
  padding: var(--space-1) 0;
  margin: 0;
  list-style: none;
}

.row {
  display: flex;
  padding-left: calc(var(--depth) * 18px);

  &.chosen {
    background: var(--color-surface-raised);
  }
}

.fold,
.name {
  display: flex;
  align-items: center;
  min-height: 28px;
  padding: 0;
  font: inherit;
  font-size: var(--font-size-sm);
  color: inherit;
  background: none;
  border: 0;
}

.fold {
  flex: none;
  justify-content: center;
  width: 24px;

  &.none {
    visibility: hidden;
  }
}

.name {
  flex: 1;
  gap: var(--space-2);
  min-width: 0;
  text-align: left;

  & span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
</style>
