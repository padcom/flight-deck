<template>
  <ToolPage :title="title" screen="ConfigSerialInjectGPS">
    <p class="note">{{ t('rtk.help') }}</p>
    <div class="wide sides">
      <div class="side">
        <label class="field">
          <span>{{ t('rtk.source') }}</span>
          <Select
            :model-value="form.kind" :options="kinds" :disabled="running" data-testid="rtk-kind"
            @update:model-value="kind => edit({ kind: kind as RtkForm['kind'] })"
          />
        </label>
        <PortFields v-if="form.kind === 'serial'" :port="form.serial" :disabled="running"
          @update:port="serial => edit({ serial })" />
        <template v-else>
          <label v-for="name in names" :key="name" class="field">
            <span>{{ t(`rtk.${name}`) }}</span>
            <TextInput
              :model-value="form[name]" :type="name === 'password' ? 'password' : 'text'" :disabled="running" :data-rtk="name"
              @update:model-value="value => edit({ [name]: value })"
            />
          </label>
          <label class="field">
            <span>{{ t('rtk.port') }}</span>
            <NumberInput
              :model-value="form.port" :disabled="running" data-rtk="port"
              @update:model-value="port => edit({ port: port ?? 0 })"
            />
          </label>
          <p v-if="form.kind === 'udp'" class="note">{{ t('rtk.udpNote') }}</p>
          <template v-if="form.kind === 'ntrip'">
            <Checkbox
              :model-value="form.sendPosition" :disabled="running"
              @update:model-value="sendPosition => edit({ sendPosition })"
            >
              {{ t('rtk.sendPosition') }}
            </Checkbox>
            <p class="note">{{ t('rtk.plain') }}</p>
          </template>
        </template>
        <RtkBase :running="running" />
        <div class="actions">
          <CommandButton command="rtk.start" look="primary" icon-position="none" />
          <CommandButton command="rtk.stop" icon-position="none" />
          <CommandButton command="rtk.save" icon-position="none" />
        </div>
      </div>
      <div class="side status">
        <p role="status" data-testid="rtk-status">{{ status }}</p>
        <p class="note" data-testid="rtk-counts">
          {{ t('rtk.counts', { bytes: state.bytes, messages: messages || '–' }) }}
        </p>
        <ul class="heard" data-testid="rtk-heard">
          <li v-for="one in heard" :key="one.id" :data-heard="one.id" :class="{ now: one.now }">
            {{ t(`rtk.heard.${one.id}`) }}: {{ t(one.now ? 'rtk.heardNow' : 'rtk.heardNot') }}
            <template v-if="one.now && one.satellites > 0">{{ t('rtk.satellites', { n: one.satellites }) }}</template>
          </li>
        </ul>
        <p v-if="running && !connected" class="note">{{ t('rtk.noVehicle') }}</p>
      </div>
    </div>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's RTK/GPS Inject: a base station's corrections, sent on to the vehicle's GPS.
import { Checkbox, NumberInput, Select, TextInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { useTimestamp } from '@vueuse/core'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RtkForm } from '../backend/toolStores'
import { useTools } from '../backend/tools'
import { useVehicle } from '../backend/vehicle'
import { everySecond } from '../flight/clock'
import { baseStatus } from './rtkStatus'
import PortFields from './PortFields.vue'
import RtkBase from './RtkBase.vue'
import ToolPage from './ToolPage.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

const { t } = useI18n()
const { form, state } = useTools().rtk
const vehicle = useVehicle()
const kinds = (['serial', 'tcp', 'udp', 'ntrip'] as const).map(value => ({ value, label: t(`rtk.kind.${value}`) }))
const running = computed(() => ['opening', 'on'].includes(state.value.phase))
const connected = computed(() => vehicle.link.value.kind === 'connected')
/** The texts of the source that is chosen. */
const names = computed<('host' | 'mount' | 'user' | 'password')[]>(() => (
  form.value.kind !== 'ntrip' ? ['host'] : ['host', 'mount', 'user', 'password']
))
const messages = computed(() => Object.entries(state.value.messages).map(([kind, count]) => `${kind} × ${count}`).join(', '))
const now = useTimestamp({ scheduler: everySecond })
const heard = computed(() => baseStatus(state.value, now.value))
const status = computed(() => {
  const { phase, reasonKey, reasonParams } = state.value
  const why = reasonKey === undefined ? '' : t(reasonKey, reasonParams ?? {})

  return `${t(`rtk.phase.${phase}`)} ${why}`
})

/**
 * Changes what is typed.
 *
 * @param change what changes
 */
function edit(change: Partial<RtkForm>): void {
  form.value = { ...form.value, ...change }
}
</script>

<style lang="postcss" scoped>
.sides {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 460px), 1fr));
  gap: var(--space-4) var(--space-6);
  align-items: start;
}

.side {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: var(--space-3);
}

.side :deep(.field) {
  grid-template-columns: 8em minmax(0, 320px);
}

.status {
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
}

.status > * {
  margin: 0;
}

.heard {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: 0;
  margin: 0;
  color: var(--color-text-muted);
  list-style: none;
}

.heard .now {
  color: var(--color-ok);
}
</style>
