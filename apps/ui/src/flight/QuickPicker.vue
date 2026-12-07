<template>
  <Dialog class="quick-picker" :title="t('flight.quick.pickTitle')" @close="emit('close')">
    <TextInput
      v-model="query"
      data-initial-focus
      :placeholder="t('flight.quick.search')"
      :aria-label="t('flight.quick.search')"
      autocomplete="off"
      @keydown.enter.prevent="first && emit('choose', first.id)"
    />
    <div class="list">
      <section v-for="group in groups" :key="group.id" :aria-label="group.label">
        <h3>{{ group.label }}</h3>
        <div class="fields">
          <button
            v-for="field in group.fields"
            :key="field.id"
            type="button"
            class="field"
            :class="{ current: field.id === current }"
            :aria-pressed="field.id === current ? 'true' : 'false'"
            :data-field="field.id"
            @click="emit('choose', field.id)"
          >
            <span class="name">{{ field.label }}</span>
            <span class="now">{{ field.text }}</span>
          </button>
        </div>
      </section>
      <p v-if="groups.length === 0" class="muted" role="status">{{ t('flight.quick.noMatch') }}</p>
    </div>
    <template #actions>
      <Button @click="emit('close')">{{ t('flight.quick.cancel') }}</Button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
// The list a cell of the Quick view's value is chosen from: every value, in groups, each with what it is now (so that one the
// vehicle doesn't send shows as a dash), and a search over their names. Enter in the search takes the first one found.
import { Button, Dialog, TextInput } from '@flight-deck/design'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { fieldText, fieldsOf } from './fields'

defineProps<{
  /** The value the cell shows now. */
  current: string
}>()

const emit = defineEmits<{
  /** A value was chosen. */
  choose: [field: string]
  /** None was. */
  close: []
}>()

const { t } = useI18n()
const { state } = useVehicle()
const query = ref('')
const all = fieldsOf(state.value).map(field => ({ field, label: t(field.labelKey, { number: field.number }) }))
const words = computed(() => query.value.toLowerCase().split(/\s+/u))

/**
 * Whether a name has every word that is searched for.
 *
 * @param label the name
 * @returns true when it has
 */
function matches(label: string): boolean {
  const name = label.toLowerCase()

  return words.value.every(word => name.includes(word))
}

const found = computed(() => all.filter(one => matches(one.label)))
const first = computed(() => (query.value.trim() === '' ? undefined : found.value[0]?.field))

/**
 * The values of a group that were found.
 *
 * @param group the group
 * @returns them, with what they are now
 */
function inGroup(group: string): { id: string, label: string, text: string }[] {
  return found.value
    .filter(one => one.field.group === group)
    .map(({ field, label }) => ({ id: field.id, label, text: fieldText(field, state.value) }))
}

const groups = computed(() => [...new Set(found.value.map(one => one.field.group))].map(id => ({
  id, label: t(`flight.fieldGroup.${id}`), fields: inGroup(id),
})))
</script>

<style lang="postcss" scoped>
.quick-picker {
  width: min(52rem, calc(100vw - 2rem));
}

.list {
  height: min(32rem, 60vh);
  margin-top: var(--space-3);
  overflow: auto;
}

h3 {
  margin: var(--space-3) 0 var(--space-1);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.fields {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: var(--space-1);
}

.field {
  display: flex;
  gap: var(--space-2);
  align-items: baseline;
  justify-content: space-between;
  min-height: 2.25rem;
  padding: var(--space-1) var(--space-2);
  font: inherit;
  color: var(--color-text);
  text-align: left;
  background: none;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
}

.field:hover {
  background: var(--color-surface-raised);
}

.field.current {
  background: var(--color-accent-soft);
  border-color: var(--color-accent);
}

.field:focus-visible {
  outline: 2px solid var(--color-accent);
}

.now {
  flex: none;
  font-family: var(--font-mono);
  color: var(--color-text-muted);
}
</style>
