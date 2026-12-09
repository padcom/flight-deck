<template>
  <button
    type="button" class="link" :data-step="id" :aria-current="current ? 'step' : undefined"
    @click="run('wizard.step', { step: id })"
  >
    <span class="mark" :class="{ done }"><Icon v-if="done" name="check" :aria-label="t('wizard.done')" /></span>
    <slot />
  </button>
</template>

<script setup lang="ts">
// A step in the wizard's list.
import { Icon } from '@flight-deck/design'
import { useCommandRunner } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'

defineProps<{
  /** The step. */
  id: string
  /** Whether it is shown. */
  current?: boolean
  /** Whether it is done. */
  done?: boolean
}>()

const { t } = useI18n()
const run = useCommandRunner()
</script>

<style lang="postcss" scoped>
.link {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  width: 100%;
  padding: var(--space-1) var(--space-2);
  font: inherit;
  color: var(--color-text);
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
  border-left: 2px solid transparent;
}

.link:hover,
.link[aria-current] {
  background: var(--color-surface-raised, rgb(255 255 255 / 6%));
}

.link[aria-current] {
  font-weight: 600;
  border-left-color: var(--color-accent);
}

.mark {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border: 1px solid var(--color-border-strong);
  border-radius: 50%;
}

.mark.done {
  color: var(--color-ok, #a3d03c);
  border-color: currentcolor;
}
</style>
