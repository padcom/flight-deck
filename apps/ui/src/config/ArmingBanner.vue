<template>
  <Banner :tone="holds ? 'warn' : 'info'" class="arming-banner" data-testid="arming-banner">
    <div class="line" role="status">
      <span>{{ t(holds ? 'flight.arming.fixing' : 'flight.arming.fixed', { reason }) }}</span>
      <CommandButton command="arming.show" icon-position="none" />
      <CommandButton command="arming.leave" icon-position="none" />
    </div>
  </Banner>
</template>

<script setup lang="ts">
// Over a page the user came to from the arming helper: what they came to put right, and whether it still holds.
import { Banner } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { sameAs } from '../flight/arming'
import { useArmingReasons } from '../flight/armingReasons'

const props = defineProps<{
  /** The vehicle's words. */
  reason: string
}>()

const { t } = useI18n()
const { reasons } = useArmingReasons()
const holds = computed(() => (
  [...reasons.value.now, ...reasons.value.tried].some(text => sameAs(text) === sameAs(props.reason))
))
</script>

<style lang="postcss" scoped>
.arming-banner {
  flex: none;
  margin: var(--space-3) var(--space-6) 0;
}

.line {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-3);
  align-items: center;
}
</style>
