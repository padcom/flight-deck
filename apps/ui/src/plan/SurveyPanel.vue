<template>
  <div class="survey" data-testid="survey">
    <div class="survey-do">
      <CommandButton :command="command" :args="args" look="primary" icon-position="none" />
      <CommandButton command="survey.open" icon-position="none" />
      <CommandButton command="survey.save" icon-position="none" />
      <CommandButton command="survey.longest" icon-position="none" />
      <CommandButton command="camera.photo" icon-position="none" />
      <CommandButton command="camera.save.ask" icon-position="none" />
      <CommandButton command="camera.remove.ask" icon-position="none" />
      <Checkbox v-for="name in checks" :key="name" v-model="form[name]">{{ t(`plan.survey.${name}`) }}</Checkbox>
    </div>
    <ul class="survey-figures" data-testid="survey-figures" role="status">
      <li v-for="(value, name) in figures" :key="name">{{ t(`plan.survey.${name}`, { value }) }}</li>
    </ul>
    <div class="survey-fields">
      <label>{{ t('plan.survey.camera') }}
        <Select :model-value="form.camera" :options="cameras" data-testid="survey-camera" @update:model-value="take" />
      </label>
      <label v-for="{ name, options } in choices" :key="name">{{ t(`cmd.survey.arg.${name}`) }}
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
  CAMERA_FIELDS, COMMON_FIELDS, FIRST_FORM, GRID_FIELDS, SERVO_FIELDS, SPIRAL_FIELDS, type SurveyField, WALL_FIELDS,
  WALL_GRID_FIELDS, formSetting, surveyArgs, surveyOf, withCamera,
} from './surveyForm'

const { t } = useI18n()
const { areas, preview, footprints, survey: opened } = useAreas()
const form = persisted(localStorage, 'flight-deck:survey', FIRST_FORM, formSetting)
const ownCameras = useOwnCameras()
const cameras = computed(() => [
  { value: 'own', label: t('plan.survey.own') },
  { value: 'none', label: t('plan.survey.none') },
  ...[...Object.keys(ownCameras.value), ...CAMERAS.keys()].map(name => ({ value: name, label: name })),
])
const grid = computed(() => form.value.camera === 'none')
const GROUND_CHECKS = ['cross', 'spiral', 'spline', 'footprints'] as const
const WALL_CHECKS = ['corners', 'back'] as const
const checks = computed(() => [
  ...['wall', 'takeoff', 'land', 'turned', 'setSpeed'] as const,
  ...form.value.wall ? WALL_CHECKS : GROUND_CHECKS,
  ...form.value.spiral && !form.value.wall ? ['edge'] as const : [],
])
const starts = SURVEY_STARTS.map(value => ({ value, label: t(`plan.survey.starts.${value}`) }))
const sides = ['left', 'right'].map(value => ({ value, label: t(`plan.survey.sides.${value}`) }))
const shutters = SURVEY_SHUTTERS.map(value => ({ value, label: t(`plan.survey.shutters.${value}`) }))
const choices = computed(() => [
  form.value.wall ? { name: 'side', options: sides } as const : { name: 'start', options: starts } as const,
  { name: 'shutter', options: shutters } as const,
])
/** The numbers of what is flown: along a wall, or over the ground. */
const shapeFields = computed<readonly SurveyField[]>(() => {
  const { wall, spiral } = form.value
  const ground = spiral ? [...COMMON_FIELDS, ...SPIRAL_FIELDS] : COMMON_FIELDS
  const [own, metres] = wall ? [WALL_FIELDS, WALL_GRID_FIELDS] : [ground, GRID_FIELDS]

  return grid.value ? [...own, ...metres] : own
})
const fields = computed<SurveyField[]>(() => [
  ...shapeFields.value,
  ...grid.value ? [] : [...CAMERA_FIELDS, 'pixels'] as const,
  ...form.value.shutter.startsWith('servo') ? SERVO_FIELDS : [],
  'speed',
])
const command = computed(() => {
  if (form.value.wall) {
    return 'survey.facade'
  }

  return grid.value ? 'survey.grid' : 'survey.camera'
})
const args = computed(() => surveyArgs(form.value))
const { state: vehicle } = useVehicle()
const { home: planned } = usePlan()
const home = computed(() => vehicle.value.home ?? planned.value)
const survey = computed(() => surveyOf(areas.value.polygon, form.value, home.value, ownCameras.value))
const pictureFigures = computed(() => {
  const { resolution, footprint, every, shutter } = survey.value
  const all: [string, unknown, string][] = [
    ['resolution', resolution, Number(resolution).toFixed(1)],
    ['footprint', footprint, [...footprint ?? []].map(side => side.toFixed(1)).join(' × ')],
    ['every', every, every.toFixed(1)],
    ['exposure', shutter, `1/${shutter}`],
  ]

  return Object.fromEntries(all.filter(([, known]) => Boolean(known)).map(([name, , words]) => [name, words]))
})
const figures = computed<Record<string, string | number>>(() => {
  const { area, distance, lines, pictures, spacing, seconds, turn } = survey.value

  return {
    area: (area / 10_000).toFixed(2), distance: (distance / 1000).toFixed(2), lines, spacing: spacing.toFixed(1), pictures,
    time: (seconds / 60).toFixed(1), turn: turn.toFixed(0), ...pictureFigures.value,
  }
})

/** The overlaps, and what each is along a wall. */
const OVERLAPS = { overlap: 'sidelap', sidelap: 'overlap' } as const

/**
 * A field's label.
 *
 * @param name the field
 * @returns the words
 */
function label(name: SurveyField): string {
  const others: Partial<Record<SurveyField, string>> = { speed: 'plan.survey.speed', pixels: 'cmd.camera.pixels' }

  // (along a wall the lines are above each other: which overlap is which changes places)
  const turned = form.value.wall && name in OVERLAPS ? OVERLAPS[name as keyof typeof OVERLAPS] : name

  return t(others[name] ?? `cmd.survey.arg.${turned}`)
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
    const camera = ['sensorWidth', 'sensorHeight', 'focal', 'pixels'].includes(name) ? 'own' : form.value.camera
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
  footprints.value = survey.value.footprints
})
onBeforeUnmount(() => {
  preview.value = []
  footprints.value = []
})
</script>
