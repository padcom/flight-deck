<template>
  <div class="preflight">
    <ul class="checks">
      <li v-for="check in checks" :key="check.id" :class="check.standing" :data-check="check.id" :data-standing="check.standing">
        <span class="sign" aria-hidden="true">{{ SIGNS[check.standing] }}</span>
        <span>{{ t(`flight.preflight.${check.id}`) }}</span>
        <span class="text">{{ check.text }}</span>
        <span class="standing">{{ t(`flight.preflight.standing.${check.standing}`) }}</span>
      </li>
    </ul>
    <ul v-if="own.length > 0" class="checks">
      <li v-for="(check, i) in own" :key="i" :class="check.standing" :data-own-check="i" :data-standing="check.standing">
        <span class="sign" aria-hidden="true">{{ SIGNS[check.standing] }}</span>
        <span>{{ check.words }}</span>
        <span class="text">{{ check.text }}</span>
        <Button
          :aria-label="t('flight.preflight.removeOf', { name: check.words })"
          @click="run('preflight.removeValue', { index: i })"
        >
          ×
        </Button>
      </li>
    </ul>
    <div class="row">
      <CommandButton command="preflight.addValue.ask" icon-position="none" />
      <CommandButton command="preflight.addParam.ask" icon-position="none" />
    </div>
    <h3 class="title">{{ t('flight.preflight.own') }}</h3>
    <div v-for="name in names" :key="name" class="row">
      <Checkbox :model-value="ticked.includes(name)" @update:model-value="on => run('preflight.tick', { name, on })">
        {{ name }}
      </Checkbox>
      <Button :aria-label="t('flight.preflight.removeOf', { name })" @click="run('preflight.remove', { name })">×</Button>
    </div>
    <form class="row" @submit.prevent="add">
      <TextInput v-model="typed" :aria-label="t('flight.preflight.new')" :placeholder="t('flight.preflight.new')" />
      <Button type="submit">{{ t('flight.preflight.add') }}</Button>
      <CommandButton command="preflight.untick" icon-position="none" />
    </form>
  </div>
</template>

<script setup lang="ts">
// The PreFlight view: what the app can check of the vehicle before a flight, and the user's own list to tick (kept; the ticks are
// for this flight only).
import { useTimestamp } from '@vueuse/core'
import { everySecond } from './clock'
import { Button, Checkbox, TextInput } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { useParams } from '../backend/params'
import { quickField } from './fields'
import { PARAM, checksOf, ownCheck } from './preflight'
import { usePreflight } from './preflightList'

const SIGNS = { good: '✓', bad: '✗', unknown: '?' }
const { t } = useI18n()
const { state } = useVehicle()
const now = useTimestamp({ scheduler: everySecond })
const checks = computed(() => checksOf(state.value, now.value))
const { names, ticked, values } = usePreflight()
const params = useParams()

/**
 * What a check of the user's own is of.
 *
 * @param field the value, or the parameter
 * @returns its name
 */
function nameOf(field: string): string {
  const known = quickField(field)

  return known === undefined ? field.replace(PARAM, '') : t(known.labelKey, { number: known.number })
}

const valueOf = (name: string): number | undefined => params.facts(name).vehicle
const own = computed(() => values.value.map(check => ({
  ...ownCheck(check, state.value, valueOf),
  words: t('warnings.rule', { name: nameOf(check.field), side: t(`warnings.${check.side}`), limit: check.limit }),
})))
const run = useCommandRunner()
const typed = ref('')

/** Adds the check typed. */
function add(): void {
  void run('preflight.add', { name: typed.value })
  typed.value = ''
}
</script>

<style lang="postcss" scoped>
.preflight {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
}

.checks {
  padding: 0;
  margin: 0;
  list-style: none;
}

.checks li {
  display: grid;
  grid-template-columns: 1.5em 1fr auto 7em;
  gap: var(--space-2);
  padding: var(--space-1) 0;
  border-bottom: 1px solid var(--color-border);
}

.good .sign,
.good .standing {
  color: var(--color-ok);
}

.bad .sign,
.bad .standing {
  color: var(--color-error);
}

.text {
  font-family: var(--font-mono);
}

.title {
  margin: 0;
  font-size: var(--font-size-md);
}

.row {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  justify-content: space-between;
}
</style>
