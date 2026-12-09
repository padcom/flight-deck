<template>
  <section class="changes" :aria-label="t('wizard.proposed')" data-testid="wizard-changes">
    <p v-if="here.length === 0" class="none">{{ t('wizard.nothing') }}</p>
    <template v-else>
      <table>
        <thead>
          <tr>
            <th scope="col"><span class="unseen">{{ t('wizard.choose') }}</span></th>
            <th v-for="name in ['parameter', 'current', 'value', 'reason']" :key="name" scope="col">{{ t(`wizard.${name}`) }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="one in here" :key="one.name" :data-proposal="one.name" :class="{ set: isSet(one) }">
            <td>
              <Icon v-if="isSet(one)" name="check" :aria-label="t('wizard.done')" />
              <Checkbox
                v-else :model-value="!left.has(one.name)" :aria-label="one.name"
                @update:model-value="wanted => choose(one.name, wanted)"
              />
            </td>
            <td><code>{{ one.name }}</code></td>
            <td class="number">{{ numberText(one.current!) }}</td>
            <td class="number">{{ numberText(one.value) }}</td>
            <td lang="en">{{ one.reason }}</td>
          </tr>
        </tbody>
      </table>
      <CommandButton
        v-if="open.length > 0" command="wizard.use" :args="{ step: step.id, names: open.join(',') }" icon-position="none"
      />
      <CommandButton v-else-if="wanted.length > 0" command="params.write" look="primary" icon-position="left" />
    </template>
    <p v-if="missing.length > 0" class="none">{{ t('wizard.missing', { names: missing.join(', ') }) }}</p>
  </section>
</template>

<script setup lang="ts">
// The values a step proposes beside the vehicle's: those chosen become drafts, which the Write command writes.
import { Checkbox, Icon } from '@flight-deck/design'
import { numberText } from '@flight-deck/numbers'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useWizard } from './state'
import type { Step } from './steps'
import { isSet, proposals } from './values'

const props = defineProps<{
  /** The step. */
  step: Step
}>()

const { t } = useI18n()
const params = useParams()
const { parts } = useWizard()
const left = ref(new Set<string>())
const all = computed(() => proposals(props.step, parts.value, name => params.values.value.get(name)?.value))
const here = computed(() => all.value.filter(one => one.current !== undefined))
const wanted = computed(() => here.value.filter(one => !isSet(one) && !left.value.has(one.name)))
/** Those that are no drafts yet. */
const open = computed(() => wanted.value.filter(({ name, value }) => params.facts(name).draft !== value).map(({ name }) => name))

/** What the vehicle does not have, when another parameter of the kind is there to switch it on. */
const missing = computed(() => all.value.filter(one => one.current === undefined && SWITCHED.test(one.name)).map(one => one.name))

/**
 * Takes a value, or leaves it.
 *
 * @param name the parameter
 * @param take whether it is taken
 */
function choose(name: string, take: boolean): void {
  left.value = new Set(take ? [...left.value].filter(one => one !== name) : [...left.value, name])
}
</script>

<script lang="ts">
/** The parameters a vehicle has only once others are on. */
const SWITCHED = /^(?:INS_HNTCH_|INS_LOG_|QUIK_|MAGH_|SERVO_BLH_)/u
</script>

<style lang="postcss" scoped>
.changes {
  display: grid;
  gap: var(--space-3);
  justify-items: start;
}

table {
  border-collapse: collapse;
}

th,
td {
  padding: var(--space-1) var(--space-4) var(--space-1) 0;
  text-align: left;
  border-bottom: 1px solid var(--color-border);
}

th,
.set {
  color: var(--color-text-muted);
}

.number {
  font-family: var(--font-mono);
}

.none {
  margin: 0;
  color: var(--color-text-muted);
}

.unseen {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
</style>
