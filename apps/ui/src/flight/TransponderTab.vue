<template>
  <div class="transponder-tab">
    <p v-if="transponder === null" role="status">{{ t('transponder.none') }}</p>
    <template v-else>
      <dl>
        <template v-for="[name, value] in facts" :key="name">
          <dt>{{ t(`transponder.${name}`) }}</dt>
          <dd :data-transponder="name">{{ value }}</dd>
        </template>
      </dl>
      <p v-for="fault in transponder.faults" :key="fault" class="fault" role="alert">{{ t(fault) }}</p>
    </template>
    <label class="field">
      <span>{{ t('transponder.squawk') }}</span>
      <TextInput v-model="squawk" maxlength="4" inputmode="numeric" data-testid="squawk" />
    </label>
    <label class="field">
      <span>{{ t('transponder.flight') }}</span>
      <TextInput v-model="flight" maxlength="8" data-testid="flight-id" />
    </label>
    <div class="buttons">
      <CommandButton
        v-for="mode in TRANSPONDER_MODES" :key="mode" command="transponder.set" :label="t(`transponder.mode.${mode}`)"
        :args="{ mode, squawk, flight: flight.toUpperCase() }" icon-position="none"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
// The Transponder view: how the vehicle's transponder is, and what it is to send.
import { TRANSPONDER_MODES } from '@flight-deck/contract'
import { TextInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { whenever } from '@vueuse/core'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import { useVehicle } from '../backend/vehicle'

/** UAVIONIX_ADSB_OUT_STATUS. */
const STATUS = 10_008
const { t } = useI18n()
const { transponder, rate } = useTools().link
const vehicle = useVehicle()
const [squawk, flight] = [ref(transponder.value?.squawk ?? '1200'), ref(transponder.value?.flight ?? '')]
const facts = computed(() => {
  const now = transponder.value!

  return [
    ['squawk', now.squawk],
    ['flight', now.flight],
    ['modes', now.modes.join(' ') || t('transponder.mode.standby')],
    ['ident', t(`transponder.yes.${String(now.ident)}`)],
    ['ground', t(`transponder.yes.${String(now.ground)}`)],
    ['integrity', now.integrity],
    ['accuracy', now.accuracy],
  ]
})

// It says how it is only when it is asked to.
whenever(() => vehicle.link.value.kind === 'connected', () => rate(STATUS, 1), { immediate: true })

// What it has already is begun with.
whenever(transponder, now => {
  [squawk.value, flight.value] = [now.squawk, now.flight]
}, { once: true })
</script>

<style lang="postcss" scoped>
.transponder-tab {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-4);
}

dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: var(--space-1) var(--space-4);
  margin: 0;
}

dd {
  margin: 0;
  font-family: var(--font-mono);
}

.field {
  display: grid;
  gap: var(--space-1);
}

.fault {
  margin: 0;
  color: var(--color-error);
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
