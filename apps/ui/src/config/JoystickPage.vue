<template>
  <ToolPage :title="title" screen="JoystickSetup">
    <p class="note">{{ t('joystick.help') }}</p>
    <Banner tone="warn">{{ t('joystick.note') }}</Banner>
    <p role="status" data-testid="joystick-state">{{ t(on ? 'joystick.on' : 'joystick.off') }}</p>
    <p data-testid="joystick-pad">{{ pad?.id ?? t('joystick.none') }}</p>
    <p v-if="pad !== null" class="note" data-testid="joystick-moved">{{ moved }}</p>
    <table class="channels">
      <thead>
        <tr>
          <th v-for="name in HEADS" :key="name" scope="col">{{ t(`joystick.${name}`) }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(channel, i) in channels" :key="i" :data-channel="i + 1">
          <th scope="row">{{ i + 1 }}</th>
          <td>
            <Select
              :model-value="channel.source" :options="sources" :disabled="on" :aria-label="t('joystick.source')"
              @update:model-value="source => edit(i, { source })"
            />
          </td>
          <td>
            <Checkbox
              :model-value="channel.reverse" :disabled="on" :aria-label="t('joystick.reverse')"
              @update:model-value="reverse => edit(i, { reverse })"
            />
          </td>
          <td>
            <NumberInput
              :model-value="channel.expo" :disabled="on" :aria-label="t('joystick.expo')"
              @update:model-value="expo => edit(i, { expo: expo ?? 0 })"
            />
          </td>
          <td data-testid="joystick-pulse">{{ pulses[i] }}</td>
        </tr>
      </tbody>
    </table>
    <div class="actions">
      <CommandButton command="joystick.start" icon-position="none" />
      <CommandButton command="joystick.stop" look="primary" icon-position="none" />
    </div>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's Joystick: which stick or button moves which channel of the vehicle's radio, and what it comes to now.
import { Banner, Checkbox, NumberInput, Select } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, onBeforeUnmount, onMounted, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { type JoystickChannel, type Pad, limitsOf, pulseOf } from '../backend/joystick'
import { useParams } from '../backend/params'
import { useTools } from '../backend/tools'
import ToolPage from './ToolPage.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

const HEADS = ['channel', 'source', 'reverse', 'expo', 'pulse'] as const
/** How often the joystick is looked at (ms). */
const LOOK_MS = 100

const { t } = useI18n()
const params = useParams()
const { joystick } = useTools()
const { channels, on } = joystick

/**
 * The joystick as it is now (the browser's object may be one that changes by itself).
 *
 * @returns a copy of it, or null
 */
function look(): Pad | null {
  const now = joystick.pad()

  return now === null ? null : { id: now.id, axes: [...now.axes], buttons: now.buttons.map(({ value }) => ({ value })) }
}

const pad = shallowRef(look())
const timer = { id: 0 }
onMounted(() => {
  timer.id = window.setInterval(() => {
    pad.value = look()
  }, LOOK_MS)
})
onBeforeUnmount(() => window.clearInterval(timer.id))

/**
 * A source's name.
 *
 * @param source the source
 * @returns the name
 */
function nameOf(source: string): string {
  const [kind, n] = source.split(':')

  return t(`joystick.${kind}`, { n: Number(n) })
}

/** The sources the joystick has, and those that are chosen. */
const sources = computed(() => {
  const { axes, buttons } = pad.value ?? { axes: [], buttons: [] }
  const all = [...axes.map((_, n) => `axis:${n}`), ...buttons.map((_, n) => `button:${n}`)]
  const chosen = channels.value.map(c => c.source).filter(s => s !== '' && !all.includes(s))

  const named = [...all, ...new Set(chosen)].map(value => ({ value, label: nameOf(value) }))

  return [{ value: '', label: t('joystick.radio') }, ...named]
})

const moved = computed(() => {
  const { axes, buttons } = pad.value ?? { axes: [], buttons: [] }
  const pressed = buttons.flatMap((b, n) => (b.value > 0.5 ? [t('joystick.button', { n })] : []))

  return [...axes.map((value, n) => `${t('joystick.axis', { n })}: ${value.toFixed(2)}`), ...pressed].join(', ')
})
const limits = computed(() => limitsOf(name => params.values.value.get(name)?.value))
const pulses = computed(() => channels.value.map((channel, i) => {
  const pulse = pad.value === null ? -1 : pulseOf(pad.value, channel, limits.value(i + 1))

  return pulse === -1 ? t('joystick.radio') : `${pulse} µs`
}))

/**
 * Changes what moves a channel.
 *
 * @param index the channel
 * @param change what changes
 */
function edit(index: number, change: Partial<JoystickChannel>): void {
  channels.value = channels.value.map((channel, i) => (i === index ? { ...channel, ...change } : channel))
}
</script>

<style lang="postcss" scoped>
.channels {
  border-collapse: collapse;
}

.channels th,
.channels td {
  padding: var(--space-1) var(--space-3) var(--space-1) 0;
  font-weight: 500;
  text-align: left;
}
</style>
