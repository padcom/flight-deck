<template>
  <section class="frame-type" :aria-label="title" :data-screen="legacy ? 'ConfigFrameType' : 'ConfigFrameClassType'">
    <header class="head">
      <h2 class="title">{{ title }}</h2>
      <CommandButton command="params.write" look="primary" icon-position="left" />
    </header>
    <FrameChoices
      v-if="!legacy"
      param="FRAME_CLASS"
      :legend="t('setup.frame.classLegend')"
      :choices="classes"
      :facts="params.facts('FRAME_CLASS')"
      :rejection="rejected('FRAME_CLASS')"
      :disabled="off"
      @choose="value => params.draft('FRAME_CLASS', value)"
      @keep="params.settle('FRAME_CLASS', 'keep')"
      @take="params.settle('FRAME_CLASS', 'take')"
    />
    <FrameChoices
      :param="typeParam"
      :legend="t('setup.frame.typeLegend')"
      :choices="FRAME_TYPES"
      :allowed-values="allowedTypes"
      :facts="params.facts(typeParam)"
      :rejection="rejected(typeParam)"
      :disabled="off"
      @choose="value => params.draft(typeParam, value)"
      @keep="params.settle(typeParam, 'keep')"
      @take="params.settle(typeParam, 'take')"
    />
    <p v-if="!legacy && allowedTypes?.length === 0" class="note" role="note">{{ t('setup.frame.noTypes') }}</p>
    <p class="note" role="note">{{ t('setup.frame.y6bNote') }}</p>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Frame Type pages: ConfigFrameClassType (Copter 3.5 and later: the class, FRAME_CLASS, and the type,
// FRAME_TYPE, among those the class has) and, `legacy`, ConfigFrameType (before 3.5: FRAME, one of six frames). MP writes a
// choice at once; here it is a draft in the parameter store, and the Write command writes the drafts (each read back), as on
// every Setup page. The choices and pictures are in frames.ts.
import { shownValue } from '@flight-deck/param-metadata'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import FrameChoices from './FrameChoices.vue'
import { FRAME_TYPES, classChoices, typesOfClass } from './frames'

const props = withDefaults(defineProps<{
  /** Its title. */
  title: string
  /** ConfigFrameType: FRAME alone (Copter before 3.5). */
  legacy?: boolean
}>(), { legacy: false })

const { t } = useI18n()
const params = useParams()
const vehicle = useVehicle()

const off = computed(() => vehicle.link.value.kind !== 'connected')
const typeParam = computed(() => (props.legacy ? 'FRAME' : 'FRAME_TYPE'))
const frameClass = computed(() => shownValue(params.facts('FRAME_CLASS')))
const classes = computed(() => classChoices(frameClass.value))
/** The types that can be chosen: every one of FRAME's (legacy), else those of the class. */
const allowedTypes = computed(() => (props.legacy ? undefined : typesOfClass(frameClass.value)))

/**
 * Why a write was rejected, in words.
 *
 * @param name the parameter
 * @returns the words, or undefined
 */
function rejected(name: string): string | undefined {
  const rejection = params.rejection(name)

  return rejection === undefined ? undefined : t(rejection.key, rejection.params)
}
</script>

<style lang="postcss" scoped>
.frame-type {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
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

.note {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}
</style>
