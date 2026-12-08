<template>
  <div class="boxes" :class="{ dense: layout.columns > 1 }" :style="{ '--columns': layout.columns }" data-testid="tuning-boxes">
    <div v-if="layout.lock !== undefined" class="lock" :style="{ gridRow: layout.lock }"><slot name="lock" /></div>
    <div v-for="place in places" :key="`${place.column}-${place.row}`" class="place" :style="styleOf(place)">
      <component
        :is="box.heading === undefined ? 'div' : 'fieldset'"
        v-for="box in place.boxes" :key="box.fields[0]!.control" class="box" :data-box="box.group"
        :style="{ '--across': box.across ?? 1 }"
      >
        <legend v-if="box.heading !== undefined">{{ t(box.heading.key) }}</legend>
        <FieldLine
          v-for="field in box.fields" :key="field.control" :row="rowOf(field)" :control="field.control"
          :label="field.label ? t(field.label.key) : ''" :values="field.item?.values"
          @change="value => emit('change', rowOf(field)!.id, value)"
          @keep="emit('keep', rowOf(field)!.id)"
          @take="emit('take', rowOf(field)!.id)"
        />
      </component>
    </div>
  </div>
</template>

<script setup lang="ts">
// The fields of a tuning page where Mission Planner has them (tuningLayout.ts): boxes in columns, each field with its label at
// its left. A field the vehicle has no parameter for is empty and off, so that the others stay where they are.
import type { FormRow, ParamRow } from '@flight-deck/ui-forms'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { type PageDescriptor, describePage } from './descriptor'
import FieldLine from './FieldLine.vue'
import { specOf } from './specs'
import { type DrawnField, type DrawnPlace, type Layout, laidOut } from './tuningLayout'

const props = defineProps<{
  /** What is where. */
  layout: Layout
  /** The page for the vehicle. */
  page: PageDescriptor
  /** Its rows. */
  rows: FormRow[]
}>()

const emit = defineEmits<{
  /** A field was changed: its parameter and the value. */
  change: [id: string, value: number]
  /** The draft is kept over what the vehicle changed. */
  keep: [id: string]
  /** The vehicle's new value is taken. */
  take: [id: string]
}>()

const { t } = useI18n()
const whole = computed(() => describePage(specOf(props.page.screen)!, () => true))
const places = computed(() => laidOut(props.layout, props.page, whole.value))
const rowsById = computed(() => new Map(props.rows.flatMap(row => (row.kind === 'param' ? [[row.id, row] as const] : []))))

/**
 * A field's row.
 *
 * @param field the field
 * @returns its row, or undefined for one the vehicle does not have
 */
function rowOf(field: DrawnField): ParamRow | undefined {
  return rowsById.value.get(field.item?.id ?? '')
}

/**
 * Where a place is in the grid.
 *
 * @param place the place
 * @returns its style
 */
function styleOf(place: DrawnPlace): Record<string, string> {
  return {
    gridColumn: `${place.column} / span ${place.columns ?? 1}`,
    gridRow: `${place.row} / span ${place.rows ?? 1}`,
  }
}
</script>

<style lang="postcss" scoped>
.boxes {
  display: grid;
  grid-template-columns: repeat(var(--columns), minmax(150px, 1fr));
  container-type: inline-size;
  gap: var(--space-3);
  align-items: start;
  width: 100%;
  max-width: max(460px, var(--columns) * 300px);
}

.lock {
  grid-column: 1 / -1;
}

.place {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
}

.box {
  box-sizing: border-box;
  display: grid;
  grid-template-columns: repeat(var(--across), minmax(0, 1fr));
  gap: var(--space-1) var(--space-4);
  min-width: 0;
  padding: var(--space-2) var(--space-3);
  margin: 0;
  border: 1px solid transparent;
}

fieldset.box {
  border-color: var(--color-border-strong);
  border-radius: var(--radius-md);
}

legend {
  padding: 0 var(--space-1);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

/* Where there is little room it is for the values: no units, and no numbers beside the values' names, as in Mission Planner. */
@container (width < 1000px) {
  .dense .box {
    gap: var(--space-1) var(--space-2);
    padding-inline: var(--space-2);
  }

  .dense :deep(.field) {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: var(--space-1);
    font-size: 0.75rem;
  }

  .dense :deep(.field :is(.unit, .enum-badge)) {
    display: none;
  }

  .dense :deep(.field .enum-input) {
    padding-right: 1.5rem;
  }
}
</style>
