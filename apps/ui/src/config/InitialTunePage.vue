<template>
  <section class="tune-page" :aria-label="title" data-screen="ConfigInitialParams">
    <header class="head">
      <h2 class="title">{{ title }}</h2>
      <CommandButton command="params.write" look="primary" icon-position="left" />
    </header>
    <Banner tone="warn">{{ t('setup.tune.before') }}</Banner>
    <div class="form">
      <div class="sides">
        <div class="side">
          <label v-for="name in NUMBERS" :key="name" class="field">
            <span>{{ t(`setup.tune.${name}`) }}</span>
            <NumberInput v-model="numbers[name]" :data-tune="name" />
          </label>
        </div>
        <label class="chemistry">
          <span>{{ t('setup.tune.chemistry') }}</span>
          <Select :model-value="''" :options="chemistries" @update:model-value="chosen => chemistry(chosen)" />
        </label>
      </div>
      <Checkbox v-model="flame">{{ t('setup.tune.flame') }}</Checkbox>
      <Checkbox v-model="safety">{{ t('setup.tune.safety') }}</Checkbox>
      <CommandButton command="params.initialTune" :args="args" icon-position="none" />
    </div>
    <p class="note" data-testid="tune-flown">{{ t('setup.tune.flown', later) }}</p>
    <template v-if="page.items.length > 0">
      <p class="note">{{ t('setup.tune.after') }}</p>
      <ConfigPage class="proposed" :page="page" :title="t('setup.tune.proposed')" />
    </template>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Initial Tune Parameters (ConfigInitialParams): from the propellers and the battery, the parameters a new
// copter starts its tuning from (initialTune.ts). The button is a command that makes drafts of those that change; they are
// shown as on every Setup page, to be changed, and written by the Write command.
import { Banner, Checkbox, NumberInput, Select } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import ConfigPage from './ConfigPage.vue'
import type { PageDescriptor } from './descriptor'
import { CHEMISTRIES, type Chemistry, initialTune } from './initialTune'

defineProps<{
  /** Its title. */
  title: string
}>()

const NUMBERS = ['prop', 'cells', 'full', 'empty'] as const

const { t } = useI18n()
const params = useParams()
const numbers = reactive<Record<typeof NUMBERS[number], number | null>>({ prop: 9, cells: 4, ...CHEMISTRIES.lipo })
const flame = ref(false)
const safety = ref(false)
const chemistries = computed(() => [
  { value: '', label: t('setup.tune.chooseChemistry') },
  ...Object.keys(CHEMISTRIES).map(value => ({ value, label: t(`setup.tune.${value}`) })),
])

/**
 * Takes a chemistry's volts.
 *
 * @param name the chemistry
 */
function chemistry(name: string): void {
  Object.assign(numbers, CHEMISTRIES[name as Chemistry])
}

const input = computed(() => {
  // A field left empty is 0, which the command refuses.
  const [prop, cells, full, empty] = NUMBERS.map(name => Number(numbers[name])) as [number, number, number, number]

  return { prop, cells, full, empty }
})
const args = computed(() => ({ ...input.value, flame: flame.value, safety: safety.value }))

/** What to set after the first flight: ArduPilot 4.7 has the gains of the height under other names, ten times smaller. */
const later = computed(() => {
  const [attitude, height, motors] = params.has('Q_FRAME_CLASS') ? ['Q_A', 'Q_P', 'Q_M'] : ['ATC', 'PSC', 'MOT']
  const [p, i, timesP, timesI] = params.has(`${height}_D_ACC_P`) ? ['D_ACC_P', 'D_ACC_I', 0.1, 0.2] : ['ACCZ_P', 'ACCZ_I', 1, 2]

  return {
    mix: `${attitude}_THR_MIX_MAN`, p: `${height}_${p}`, i: `${height}_${i}`, hover: `${motors}_THST_HOVER`, timesP, timesI,
  }
})

/** The parameters that have a draft, of those worked out here. */
const page = computed<PageDescriptor>(() => {
  const all = initialTune({ ...input.value, flame: true, safety: true }, name => params.has(name))
  const drafted = new Set(params.drafted())

  return {
    screen: 'ConfigInitialParams', actions: [],
    items: [...all.keys()].filter(id => drafted.has(id)).map(id => ({ kind: 'param', id, control: id })),
  }
})
</script>

<style lang="postcss" scoped>
.tune-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-height: 0;
  padding: var(--space-4) var(--space-6);
  overflow: auto;
}

.head {
  display: flex;
  gap: var(--space-4);
  align-items: center;
  justify-content: space-between;
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  align-items: flex-start;
}

.field {
  display: grid;
  grid-template-columns: 14em 7em;
  gap: var(--space-3);
  align-items: center;
}

.sides {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4) var(--space-6);
  align-items: center;
}

.side,
.chemistry {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.note {
  margin: 0;
  color: var(--color-text-muted);
}

.proposed {
  padding: 0;
  overflow: visible;
}
</style>
