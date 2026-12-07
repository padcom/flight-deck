<template>
  <section v-if="state" class="replay-bar" :aria-label="t('replay.label')" data-testid="replay-bar">
    <strong>{{ t('replay.playing', { name: state.name }) }}</strong>
    <CommandButton v-if="state.speed > 0" command="replay.pause" icon-position="none" />
    <CommandButton v-else command="replay.play" :args="{ speed: last }" icon-position="none" />
    <input
      class="slider" type="range" min="0" :max="state.duration" step="0.1" :value="state.position"
      :aria-label="t('replay.position')" @change="seek"
    >
    <span class="time">{{ clock(state.position) }} / {{ clock(state.duration) }}</span>
    <Select :model-value="String(last)" :options="speeds" :aria-label="t('cmd.replay.speedArg')" @update:model-value="set" />
  </section>
</template>

<script setup lang="ts">
// The bar of a recording that is played: where it is, pause, speed.
import { Select } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import { SPEEDS } from '../commands/replay'

const { t } = useI18n()
const run = useCommandRunner()
const { state } = useTools().replay
/** The speed it plays at when it is not paused. */
const last = ref(1)
const speeds = SPEEDS.map(speed => ({ value: String(speed), label: `${speed}×` }))

watch(state, now => {
  last.value = now?.speed || last.value
})

/**
 * A time as minutes and seconds.
 *
 * @param seconds the time
 * @returns the text
 */
function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
}

/**
 * Goes where the slider was put.
 *
 * @param event its change
 */
function seek(event: Event): void {
  void run('replay.seek', { position: Number((event.target as HTMLInputElement).value) })
}

/**
 * Plays at a speed.
 *
 * @param speed the speed
 */
function set(speed: string | number): void {
  void run('replay.play', { speed: Number(speed) })
}
</script>

<style lang="postcss" scoped>
.replay-bar {
  display: flex;
  gap: var(--space-3);
  align-items: center;
  padding: var(--space-1) var(--space-4);
  background: var(--color-warn-soft, var(--color-surface-raised));
  border-bottom: 1px solid var(--color-border);
}

.slider {
  flex: 1;
}

.time {
  font-family: var(--font-mono);
}
</style>
