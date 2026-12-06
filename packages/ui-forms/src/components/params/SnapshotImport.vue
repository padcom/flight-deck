<template>
  <section class="review" :aria-label="t('forms.import.region')">
    <div class="import">
      <p v-if="failure" class="error" role="alert">{{ failure }}</p>
      <template v-else-if="review">
        <header class="review-head">
          <h3>{{ words?.heading }}</h3>
          <p>{{ t('forms.import.summary', { differ: review.changes.length, same: review.unchanged }) }}</p>
          <p v-if="review.bookkeeping > 0" class="review-bookkeeping">
            {{ t('forms.import.bookkeeping', { count: review.bookkeeping }) }}
          </p>
        </header>
        <p v-if="review.vehicleWarning" class="review-warning" role="alert">
          {{ t('forms.import.itWas', { warning: otherVehicleText(review.vehicleWarning, t) }) }}
        </p>
        <ul v-if="review.notes.length > 0" class="review-notes" :aria-label="t('forms.import.notes')">
          <li v-for="note in review.notes" :key="noteText(note, t)">{{ noteText(note, t) }}</li>
        </ul>
        <label v-if="pickable.length > 0" class="review-pick-all">
          <input
            type="checkbox"
            data-pick-all
            :checked="allPicked"
            :indeterminate="somePicked && !allPicked"
            @change="toggleAll"
          >
          {{ t('forms.import.pickAll', { count: pickable.length }) }}
        </label>
        <div class="review-scroll">
          <table class="review-table">
            <thead>
              <tr>
                <th scope="col"><span class="visually-hidden">{{ t('forms.import.column.apply') }}</span></th>
                <th scope="col">{{ t('forms.params.column.name') }}</th>
                <th scope="col" class="num">{{ t('forms.import.column.vehicle') }}</th>
                <th scope="col">{{ words?.column }}</th>
                <th scope="col">{{ t('forms.import.column.result') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="row.change.id" :class="row.said.tone" :data-id="row.change.id">
                <td>
                  <input
                    type="checkbox"
                    :data-pick="row.change.id"
                    :aria-label="t('forms.import.apply', { id: row.change.id })"
                    :checked="picked.includes(row.change.id)"
                    :disabled="row.change.problem !== null"
                    @change="toggle(row.change.id)"
                  >
                </td>
                <th scope="row" class="name">{{ row.change.id }}</th>
                <td class="num old">{{ fromText(row.change) }}</td>
                <td class="new">→ {{ textsOf(row.change.from, row.change.to)(row.change.to) }}</td>
                <td class="result" :class="row.said.tone">{{ row.said.text }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </div>
    <div class="review-actions">
      <!-- Always in the page, so that what it says is read out as it changes. -->
      <p class="review-status" role="status">{{ status }}</p>
      <Button class="close-import" @click="emit('close')">{{ t('forms.import.close') }}</Button>
      <Button class="apply" variant="primary" :disabled="picked.length === 0" @click="stage">
        {{ t('forms.import.stage', { count: picked.length }) }}
      </Button>
    </div>
  </section>
</template>

<script setup lang="ts">
// A parameter file or a snapshot under review: Mission Planner's Load from file, as Drone Configurator has it
// (components/params/SnapshotImport.vue, MIT). A table of what it would change (the value on the vehicle, the value in the file,
// and what is to be said of it), what the file has that is not a change (notes), a line that says what is ticked, and the
// buttons. Nothing is ticked at first; Select all ticks every change that can be made, or none again. The changes that cannot be
// made say why and cannot be ticked, and a value the metadata finds unusual says so but can be ticked.
//
// The file comes in as its text (the app reads it, after its file dialog). Nothing is written from here: the ticked changes are
// said (`stage`), and the caller makes drafts of them, which are written with the other changes. (Drone Configurator wrote them
// from here, with a backup first; its store is not here, and Save is the toolbar's.)
import { Button } from '@flight-deck/design'
import {
  type Metadata,
  type ParamEntry,
  type VehicleInfo,
  isReview,
  listParams,
  reviewText,
  textsOf,
} from '@flight-deck/param-metadata'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { noteText, otherVehicleText, reasonText } from '../../lib/paramWords'
import { changeSaid, sourceWords } from '../../lib/reviewWords'

const props = withDefaults(defineProps<{
  /** The text of the file: a parameter file (`.param`, `.parm`, `.params`) or a snapshot. */
  text: string
  /** The vehicle's parameters. */
  params: readonly ParamEntry[]
  /** What the metadata says of them (empty: none loaded). */
  metadata?: Metadata
  /** The connected vehicle, if known (a snapshot of another type says so; a line for another component is not applied). */
  vehicle?: VehicleInfo | undefined
}>(), { metadata: () => new Map(), vehicle: undefined })

const emit = defineEmits<{
  /** The ticked changes: the caller makes drafts of them. */
  stage: [changes: { id: string, to: number }[]]
  /** Close was pressed. */
  close: []
}>()

const { t } = useI18n()

/**
 * The value a change is from.
 *
 * @param change the change
 * @param change.from the value now, if there is one
 * @param change.to the value wanted
 * @returns the text
 */
function fromText({ from, to }: { from: number | null, to: number }): string {
  return from === null ? t('forms.import.noValue') : textsOf(from, to)(from)
}

const reviewed = computed(() => reviewText(props.text, {
  params: listParams(props.params),
  vehicle: props.vehicle,
  options: { metadata: props.metadata },
}))
const review = computed(() => (isReview(reviewed.value) ? reviewed.value : null))
const failure = computed(() => (isReview(reviewed.value)
  ? ''
  : t('forms.import.failed', { reason: reasonText(reviewed.value, t) })))
const words = computed(() => (review.value ? sourceWords(review.value.source, t) : null))
const rows = computed(() => (review.value?.changes ?? []).map(change => ({ change, said: changeSaid(change, t) })))
const picked = ref<string[]>([])
// Another file is another review: nothing is ticked.
watch(() => props.text, () => {
  picked.value = []
})
/** The changes that can be made, which Select all ticks. */
const pickable = computed(() => rows.value.filter(row => row.change.problem === null).map(row => row.change.id))
const allPicked = computed(() => pickable.value.every(id => picked.value.includes(id)))
const somePicked = computed(() => pickable.value.some(id => picked.value.includes(id)))
const status = computed(() => (picked.value.length > 0
  ? t('forms.import.ready', { count: picked.value.length })
  : t('forms.import.tick')))

/**
 * Ticks a change, or takes its tick away.
 *
 * @param id the parameter
 */
function toggle(id: string): void {
  picked.value = picked.value.includes(id) ? picked.value.filter(one => one !== id) : [...picked.value, id]
}

/** Ticks every change that can be made, or takes every tick away when they all are. */
function toggleAll(): void {
  picked.value = allPicked.value ? [] : [...pickable.value]
}

/** Says the ticked changes that can be made. */
function stage(): void {
  const chosen = (review.value?.changes ?? []).filter(change => picked.value.includes(change.id) && change.problem === null)
  emit('stage', chosen.map(change => ({ id: change.id, to: change.to })))
}
</script>
