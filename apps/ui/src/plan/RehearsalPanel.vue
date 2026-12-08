<template>
  <section class="rehearsal" :aria-label="t('rehearsal.title')" data-testid="rehearsal">
    <header>
      <strong>{{ t('rehearsal.title') }}</strong>
      <span role="status" :class="level" data-testid="rehearsal-status">{{ verdict }}</span>
      <CommandButton v-if="running()" command="mission.rehearseStop" icon-position="none" />
      <CommandButton v-else command="mission.rehearseHide" icon-position="none" />
    </header>
    <p v-if="stale" class="warning">{{ t('rehearsal.stale') }}</p>
    <ul v-if="findings !== null">
      <li v-for="(finding, i) in findings" :key="i" :class="finding.level" :data-finding="finding.key">
        <button v-if="finding.at !== null" type="button" @click="ground.show([finding.at])">{{ words(finding) }}</button>
        <span v-else>{{ words(finding) }}</span>
      </li>
      <li class="note">{{ t('rehearsal.note') }}</li>
    </ul>
  </section>
</template>

<script setup lang="ts">
// The rehearsal of the mission: how far it is, and then what it says. A press of what has a place shows that on the map.
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import { timeText } from './pace'
import type { Finding, RehearsalRun } from './rehearsal'
import { usePlan } from './state'

const props = defineProps<{
  /** The rehearsal. */
  rehearsal: RehearsalRun
}>()

/** What is said as it is of the plan. */
const AS_PLANNED = new Set(['fenceOut', 'fenceIn', 'fenceFar', 'fenceHigh', 'airspace'])

const { t } = useI18n()
const { plan } = usePlan()
const { ground, rehearsal: { findings, running } } = useTools()
const stale = computed(() => JSON.stringify(plan.value.items) !== JSON.stringify(props.rehearsal.basis.items))
const worst = computed(() => findings.value?.filter(({ level }) => level !== 'note').length ?? 0)
const last = computed(() => ({ t: 0, wp: 0, ...props.rehearsal.points.at(-1) }))

/** What each stage is said with. */
const stages = computed<Record<string, () => string>>(() => ({
  flying: () => t('rehearsal.stage.flying', { time: timeText(last.value.t), number: last.value.wp }),
  failed: () => t('rehearsal.stage.failed', { why: t(props.rehearsal.reasonKey ?? '', props.rehearsal.reasonParams ?? {}) }),
  done: () => t(worst.value > 0 ? 'rehearsal.stage.found' : 'rehearsal.stage.fine', {
    count: worst.value, time: timeText(props.rehearsal.time ?? 0), estimate: timeText(props.rehearsal.basis.estimate.seconds),
  }),
}))
const level = computed(() => {
  const levels = [...props.rehearsal.stage === 'failed' ? ['error'] : [], ...(findings.value ?? []).map(finding => finding.level)]

  return ['error', 'warning'].find(one => levels.includes(one)) ?? ''
})
const verdict = computed(() => {
  const { stage } = props.rehearsal

  return stages.value[stage]?.() ?? t(`rehearsal.stage.${stage}`)
})

/**
 * The words of a finding.
 *
 * @param finding the finding
 * @returns the text
 */
function words(finding: Finding): string {
  const { key, params } = finding
  const times = Object.entries(params).filter(([name]) => ['flown', 'estimate'].includes(name))

  const message = `${AS_PLANNED.has(key) ? 'plan.problem' : 'rehearsal.found'}.${key}`

  return t(message, { ...params, ...Object.fromEntries(times.map(([name, s]) => [name, timeText(Number(s))])) })
}
</script>

<style lang="postcss" scoped>
.rehearsal {
  position: absolute;
  inset: auto 0 0;
  max-height: 60%;
  padding: var(--space-2) var(--space-3);
  overflow-y: auto;
  background: var(--color-surface);
  border-top: 1px solid var(--color-border);

  header {
    display: flex;
    gap: var(--space-4);
    align-items: center;
  }

  header span {
    flex: 1;
  }

  p,
  ul {
    padding: 0;
    margin: var(--space-2) 0 0;
    list-style: none;
  }

  button:not([data-command-button]) {
    padding: var(--space-1) 0;
    font: inherit;
    color: inherit;
    text-align: left;
    text-decoration: underline;
    cursor: pointer;
    background: none;
    border: 0;
  }
}

.error {
  color: var(--color-error, #ff6b6b);
}

.warning {
  color: var(--color-warn);
}

.note {
  color: var(--color-text-dim);
}
</style>
