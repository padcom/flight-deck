<template>
  <!-- Saving and loading the parameters, and comparing them with a file or with the firmware's defaults (Mission Planner's Save,
       Load and Compare), under one button, so that the toolbar stays one row. -->
  <DropPanel class="param-files" icon="file" actions :label="t('forms.files.label')" :title="t('forms.files.title')">
    <Button class="save-file" :disabled="empty" @click="save(format)">
      <Icon name="save" />{{ t('forms.files.save') }}
    </Button>
    <Button class="save-snapshot" :disabled="empty" @click="save('snapshot')">
      <Icon name="save" />{{ t('forms.files.saveSnapshot') }}
    </Button>
    <Button class="load-file" :disabled="disabled" @click="emit('load')">
      <Icon name="folder" />{{ t('forms.files.load') }}
    </Button>
    <Button class="compare-file" :disabled="empty" @click="emit('compare')">
      <Icon name="file" />{{ t('forms.files.compareFile') }}
    </Button>
    <Button class="compare-defaults" :disabled="empty || !defaultsAvailable" @click="emit('compareDefaults')">
      <Icon name="file" />{{ t('forms.files.compareDefaults') }}
    </Button>
  </DropPanel>
  <!-- What the app puts beside it (the command that loads the metadata). -->
  <slot />
</template>

<script setup lang="ts">
// The file buttons of the parameter list's toolbar, from Drone Configurator (components/params/SnapshotToolbar.vue, MIT): save
// the parameters as a parameter file or a snapshot, load a file to review it, compare with a file or with the firmware's
// defaults. It does no file dialog: a save says the file's text and a name for it (`save`), and the app writes it where the
// person chooses; `load` and `compare` ask the app to read a file, whose text it then gives to SnapshotImport or ParamCompare.
// (Drone Configurator's buttons were its commands; the app's commands can call the same.)
import { Button, DropPanel, Icon } from '@flight-deck/design'
import {
  EXTENSIONS,
  type ParamEntry,
  type ParamFileFormat,
  type VehicleInfo,
  formatParamFile,
  listParams,
  saveSnapshot,
} from '@flight-deck/param-metadata'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = withDefaults(defineProps<{
  /** The vehicle's parameters. */
  params: readonly ParamEntry[]
  /** The vehicle they are from, if known (its ids go into a QGroundControl file). */
  vehicle?: VehicleInfo | undefined
  /** The format Save writes. */
  format?: ParamFileFormat
  /** Whether the firmware's defaults are known (Compare with defaults can be used). */
  defaultsAvailable?: boolean
  /** Nothing can be loaded now, for the app's reasons (no vehicle). */
  disabled?: boolean
}>(), { vehicle: undefined, format: 'param', defaultsAvailable: false, disabled: false })

const emit = defineEmits<{
  /** A file to save: a name for it, its format, and its text. The app writes it where the person chooses. */
  save: [file: { name: string, format: ParamFileFormat | 'snapshot', text: string }]
  /** Load from file: the app reads one and gives its text to the review (SnapshotImport). */
  load: []
  /** Compare with file: the app reads one and gives its text to the comparison (ParamCompare). */
  compare: []
  /** Compare with the firmware's defaults (ParamCompare with the defaults). */
  compareDefaults: []
}>()

const { t } = useI18n()
const empty = computed(() => props.params.length === 0)

/**
 * The text of the parameters in a format.
 *
 * @param format a parameter file's format, or a snapshot
 * @returns the text
 */
function textOf(format: ParamFileFormat | 'snapshot'): string {
  const list = listParams(props.params)
  const vehicle = props.vehicle ? { vehicle: props.vehicle } : {}

  return format === 'snapshot' ? saveSnapshot(list, props.vehicle) : formatParamFile(list, format, vehicle)
}

/**
 * Says a file to save: its name (the date, and the format's extension), its format and its text.
 *
 * @param format a parameter file's format, or a snapshot
 */
function save(format: ParamFileFormat | 'snapshot'): void {
  const date = new Date().toISOString().slice(0, 10)
  const extension = format === 'snapshot' ? '.json' : EXTENSIONS[format]

  emit('save', { name: `parameters-${date}${extension}`, format, text: textOf(format) })
}
</script>
