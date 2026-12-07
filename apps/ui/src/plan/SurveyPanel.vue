<template>
  <div class="survey" data-testid="survey">
    <div class="survey-do">
      <CommandButton :command="command" :args="args" look="primary" icon-position="none" />
      <CommandButton command="survey.open" icon-position="none" />
      <CommandButton command="survey.save" icon-position="none" />
      <CommandButton command="camera.save.ask" icon-position="none" />
      <CommandButton command="camera.remove.ask" icon-position="none" />
      <CommandButton command="survey.facade.ask" icon-position="none" />
      <Checkbox v-for="name in CHECKS" :key="name" v-model="form[name]">{{ t(`plan.survey.${name}`) }}</Checkbox>
    </div>
    <ul class="survey-figures" data-testid="survey-figures" role="status">
      <li v-for="(value, name) in figures" :key="name">{{ t(`plan.survey.${name}`, { value }) }}</li>
    </ul>
    <div class="survey-fields">
      <label>{{ t('plan.survey.camera') }}
        <Select :model-value="form.camera" :options="cameras" data-testid="survey-camera" @update:model-value="take" />
      </label>
      <label v-for="(options, name) in choices" :key="name">{{ t(`cmd.survey.arg.${name}`) }}
        <Select
          :model-value="form[name]" :options="options" :data-survey="name"
          @update:model-value="value => form = { ...form, [name]: value }"
        />
      </label>
      <label v-for="name in fields" :key="name">{{ label(name) }}
        <NumberInput :model-value="form.numbers[name]" :data-survey="name" @update:model-value="value => set(name, value)" />
      </label>
    </div>
  </div>
</template>

<script setup lang="ts">
// The survey of the polygon: the camera and the numbers it is made from, its route on the map while it is thought of, and what
// it comes to. The button is the command that makes the mission.
import { Checkbox, NumberInput, Select } from '@flight-deck/design'
import { SURVEY_SHUTTERS, SURVEY_STARTS } from '@flight-deck/mission'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, onBeforeUnmount, watch, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { persisted } from '../settings'
import { useAreas } from './areas'
import { usePlan } from './state'
import { CAMERAS, useOwnCameras } from './cameras'
import {
  CAMERA_FIELDS, COMMON_FIELDS, FIRST_FORM, GRID_FIELDS, SERVO_FIELDS, type SurveyField, formSetting, surveyArgs, surveyOf,
  withCamera,
} from './surveyForm'

const { t } = useI18n()
const { areas, preview, survey: opened } = useAreas()
const form = persisted(localStorage, 'flight-deck:survey', FIRST_FORM, formSetting)
const ownCameras = useOwnCameras()
const cameras = computed(() => [
  { value: 'own', label: t('plan.survey.own') },
  { value: 'none', label: t('plan.survey.none') },
  ...[...Object.keys(ownCameras.value), ...CAMERAS.keys()].map(name => ({ value: name, label: name })),
])
const grid = computed(() => form.value.camera === 'none')
const CHECKS = ['takeoff', 'cross', 'spiral', 'turned', 'setSpeed'] as const
const choices = {
  start: SURVEY_STARTS.map(value => ({ value, label: t(`plan.survey.starts.${value}`) })),
  shutter: SURVEY_SHUTTERS.map(value => ({ value, label: t(`plan.survey.shutters.${value}`) })),
}
const fields = computed<SurveyField[]>(() => [
  ...COMMON_FIELDS, ...grid.value ? GRID_FIELDS : CAMERA_FIELDS, ...form.value.shutter === 'servo' ? SERVO_FIELDS : [], 'speed',
])
const command = computed(() => (grid.value ? 'survey.grid' : 'survey.camera'))
const args = computed(() => surveyArgs(form.value))
const { state: vehicle } = useVehicle()
const { home: planned } = usePlan()
const home = computed(() => vehicle.value.home ?? planned.value)
const survey = computed(() => surveyOf(areas.value.polygon, form.value, home.value, ownCameras.value))
const figures = computed(() => {
  const { area, distance, lines, pictures, spacing, seconds, resolution } = survey.value

  return {
    area: (area / 10_000).toFixed(2), distance: (distance / 1000).toFixed(2), lines, spacing: spacing.toFixed(1), pictures,
    time: (seconds / 60).toFixed(1), ...resolution === null ? {} : { resolution: resolution.toFixed(1) },
  }
})

/**
 * A field's label.
 *
 * @param name the field
 * @returns the words
 */
function label(name: SurveyField): string {
  return name === 'speed' ? t('plan.survey.speed') : t(`cmd.survey.arg.${name}`)
}

/**
 * Takes a camera.
 *
 * @param name its name
 */
function take(name: string): void {
  form.value = withCamera(form.value, name, ownCameras.value)
}

/**
 * Sets a number; changing a camera's own makes it one's own.
 *
 * @param name which
 * @param value the number (nothing is kept as it was)
 */
function set(name: SurveyField, value: number | null): void {
  if (value !== null) {
    const camera = ['sensorWidth', 'sensorHeight', 'focal'].includes(name) ? 'own' : form.value.camera
    form.value = { ...form.value, camera, numbers: { ...form.value.numbers, [name]: value } }
  }
}

// (a survey opened from a file is taken, and the one seen is the one saved)
watch(opened, value => {
  form.value = value ?? form.value
}, { immediate: true })
watch(form, value => {
  opened.value = value
}, { immediate: true, deep: true })

watchEffect(() => {
  preview.value = survey.value.route
})
onBeforeUnmount(() => {
  preview.value = []
})
</script>
