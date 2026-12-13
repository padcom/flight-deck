<template>
  <section class="servos" :aria-label="t('wizard.servos.title')" data-testid="plane-servos">
    <h3>{{ t('wizard.servos.title') }}</h3>
    <p>{{ t('wizard.servos.help') }}</p>
    <label class="field">
      <span>{{ t('wizard.servos.all') }}</span>
      <Select
        :model-value="''" :options="[{ value: '', label: '' }, ...travelOptions]" data-servo="all" @update:model-value="setAll"
      />
    </label>
    <table>
      <thead>
        <tr>
          <th v-for="name in ['output', 'function', 'travel']" :key="name" scope="col">{{ t(`wizard.servos.${name}`) }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(n, i) in outputs" :key="n" :data-output="n">
          <td class="number">{{ n }}</td>
          <td>
            <Select
              :model-value="String(functions[i] ?? 0)" :options="functionOptions(functions[i] ?? 0)" :data-servo="`function-${n}`"
              @update:model-value="value => setFunction(i, Number(value))"
            />
          </td>
          <td>
            <span v-if="(functions[i] ?? 0) === 0" />
            <span v-else-if="isMotor(functions[i]!, frame)">{{ t('wizard.servos.motor') }}</span>
            <Select
              v-else :model-value="travels[i] ?? 'default'" :options="travelOptions" :data-servo="`travel-${n}`"
              @update:model-value="value => setTravel(i, value as Travel)"
            />
          </td>
        </tr>
      </tbody>
    </table>
    <Banner v-for="{ fn, outputs: on } in doubled" :key="fn" tone="warn">
      {{ t('wizard.servos.twice', { name: nameOf(fn), outputs: on.join(', ') }) }}
    </Banner>
    <label v-if="frame === FRAME.single && quadplane" class="field">
      <span>{{ t('wizard.servos.single') }}</span>
      <Select
        :model-value="single" :options="singleOptions" data-servo="single" @update:model-value="value => single = value as Single"
      />
    </label>
    <fieldset v-if="quadplane && canTilt.length > 0 && tilts" class="tilting">
      <legend>{{ t('wizard.servos.tilting') }}</legend>
      <Checkbox
        v-for="motor in canTilt" :key="motor" :model-value="tilting.includes(motor)" :data-tilt="motor"
        @update:model-value="on => setTilting(motor, on)"
      >
        {{ nameOf(MOTORS[motor - 1]!) }}
      </Checkbox>
    </fieldset>
    <div><CommandButton command="wizard.servos" :args="{ values: encoded }" icon-position="none" /></div>
  </section>
</template>

<script setup lang="ts">
// A plane's servo outputs chosen in the wizard (after Methodic Configurator's plane_servo_setup): each output's function and
// travel, a warning when a motor is on two outputs; on a QuadPlane, which lift motors tilt, and whether a single or dual motor
// frame is a tailsitter or a bicopter. What is chosen becomes drafts, which the Write command writes.
import { Banner, Checkbox, Select } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import {
  FRAME, MOTORS, type ServoChoice, type Single, TILTS, type Travel, functionsFor, isMotor, outputsOf, servoValues, tiltable,
  twice,
} from './planeServos'

const { t } = useI18n()
const params = useParams()

/**
 * A value of the vehicle's.
 *
 * @param name its parameter
 * @returns it, if the vehicle has it
 */
const read = (name: string): number | undefined => params.values.value.get(name)?.value
const outputs = computed(() => outputsOf(read))
const frame = computed(() => read('Q_FRAME_CLASS'))
const quadplane = computed(() => (read('Q_ENABLE') ?? 0) > 0)
const functions = ref(outputs.value.map(n => read(`SERVO${n}_FUNCTION`) ?? 0))
const travels = ref<Travel[]>(outputs.value.map(() => 'default'))
const mask = read('Q_TILT_MASK') ?? 0
const tilting = ref(MOTORS.map((_, i) => i + 1).filter(motor => (mask & (1 << (motor - 1))) !== 0))
const single = ref<Single>((read('Q_TAILSIT_ENABLE') ?? 0) === 0 && read('Q_TILT_TYPE') === 3 ? 'bicopter' : 'tailsitter')
const travelOptions = computed(() => (['default', 'safe'] as const)
  .map(value => ({ value, label: t(`wizard.servos.travels.${value}`) })))
const singleOptions = computed(() => (['tailsitter', 'bicopter'] as const)
  .map(value => ({ value, label: t(`wizard.servos.singles.${value}`) })))
const doubled = computed(() => twice(functions.value))
const canTilt = computed(() => tiltable(functions.value, frame.value))
/** Whether something tilts: a tilt servo is chosen, or a single or dual motor frame is a bicopter. */
const tilts = computed(() => functions.value.some(fn => TILTS.includes(fn))
  || (frame.value === FRAME.single && single.value === 'bicopter'))
const choice = computed<ServoChoice>(() => ({
  functions: functions.value, travels: travels.value, tilting: tilting.value.filter(motor => canTilt.value.includes(motor)),
  single: single.value,
}))
const encoded = computed(() => Object.entries(servoValues(choice.value, outputs.value, read))
  .map(([name, value]) => `${name}=${value}`).join(','))

/**
 * A function's name, as the vehicle's definitions give it.
 *
 * @param fn the function
 * @returns its name
 */
const nameOf = (fn: number): string => params.meta('SERVO1_FUNCTION')?.values?.[String(fn)] ?? String(fn)

/**
 * The functions an output may be given.
 *
 * @param current the one it has
 * @returns them, as options
 */
const functionOptions = (current: number): { value: string, label: string }[] => functionsFor(quadplane.value, current)
  .map(fn => ({ value: String(fn), label: nameOf(fn) }))

/**
 * Gives an output a function; a new surface starts with the safe travel.
 *
 * @param i the output's place
 * @param fn the function
 */
function setFunction(i: number, fn: number): void {
  functions.value = functions.value.with(i, fn)
  travels.value = travels.value.with(i, 'safe')
}

/**
 * Gives an output a travel.
 *
 * @param i the output's place
 * @param travel the travel
 */
function setTravel(i: number, travel: Travel): void {
  travels.value = travels.value.with(i, travel)
}

/**
 * Gives every output a travel.
 *
 * @param travel the travel ('' for none)
 */
function setAll(travel: string): void {
  if (travel === 'default' || travel === 'safe') {
    travels.value = travels.value.map(() => travel)
  }
}

/**
 * Says whether a motor tilts.
 *
 * @param motor the motor (1 for Motor1)
 * @param on whether it tilts
 */
function setTilting(motor: number, on: boolean): void {
  tilting.value = on ? [...new Set([...tilting.value, motor])] : tilting.value.filter(one => one !== motor)
}
</script>

<style lang="postcss" scoped>
.servos {
  display: grid;
  gap: var(--space-3);
  justify-items: start;
}

h3,
p {
  max-width: 85ch;
  margin: 0;
}

table {
  border-collapse: collapse;
}

th,
td {
  padding: var(--space-1) var(--space-3);
  text-align: left;
}

.number {
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.field {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}

.tilting {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
  border: 1px solid var(--color-border);
}
</style>
