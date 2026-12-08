<template>
  <ToolPage :title="title" screen="ConfigDroneCAN">
    <p class="note">{{ t('can.help') }}</p>
    <label class="field">
      <span>{{ t('can.via') }}</span>
      <Select
        :model-value="can.via.value" :options="ways" :disabled="on !== null" data-testid="can-via"
        @update:model-value="via => (can.via.value = via as 'vehicle' | 'adapter')"
      />
    </label>
    <PortFields
      v-if="can.via.value === 'adapter'" :port="can.adapter.value" :disabled="on !== null"
      @update:port="port => (can.adapter.value = port)"
    />
    <Checkbox v-if="can.via.value === 'adapter'" v-model="can.allocate.value" :disabled="on !== null">
      {{ t('can.allocate') }}
    </Checkbox>
    <label v-else class="field">
      <span>{{ t('can.bus') }}</span>
      <Select
        :model-value="String(can.bus.value)" :options="BUSES" :disabled="on !== null"
        @update:model-value="bus => (can.bus.value = Number(bus))"
      />
    </label>
    <div class="actions">
      <CommandButton command="can.start" look="primary" icon-position="none" />
      <CommandButton command="can.stop" icon-position="none" />
      <CommandButton
        command="can.share" :label="t(shared === undefined ? 'can.share' : 'can.shareNot')" icon-position="none"
      />
      <span class="note" role="status">{{ on === null ? '' : t('can.count', { n: nodes.length }) }}</span>
    </div>
    <p v-if="shared !== undefined" class="note" data-testid="can-shared">{{ t('can.shared', { port: shared }) }}</p>
    <table class="nodes wide">
      <thead>
        <tr><th v-for="name in HEADS" :key="name" scope="col">{{ t(`can.${name}`) }}</th></tr>
      </thead>
      <tbody>
        <tr v-for="n in nodes" :key="n.id" :data-node="n.id">
          <td>
            <Button :aria-pressed="n.id === node" @click="can.choose(n.id)">{{ t('can.choose', { id: n.id }) }}</Button>
          </td>
          <td>{{ n.name || t('can.unnamed') }}</td>
          <td>{{ t(`can.healths.${n.health}`) }}</td>
          <td>{{ t(`can.modes.${n.mode}`) }}</td>
          <td>{{ t('can.seconds', { n: n.uptime }) }}</td>
          <td>{{ n.software }}</td>
          <td>{{ n.hardware }}</td>
        </tr>
      </tbody>
    </table>
    <ProgressBar
      v-if="updating" :value="updating.done" :label="t('can.updating', { id: updating.node })"
      data-testid="can-update"
    />
    <template v-if="node !== null">
      <h3>{{ t('can.chosen', { id: node }) }}</h3>
      <div class="actions">
        <CommandButton command="can.read" icon-position="none" />
        <CommandButton command="can.write" icon-position="none" />
        <CommandButton command="can.fileSave" icon-position="none" />
        <CommandButton command="can.fileLoad" icon-position="none" />
        <CommandButton command="can.restart" icon-position="none" />
        <CommandButton command="can.updateOnline" icon-position="none" />
        <CommandButton command="can.update" icon-position="none" />
        <span class="note" role="status">{{ busy ? t('can.reason.busy') : '' }}</span>
      </div>
      <p v-if="params?.length === 0" class="note">{{ t('can.noParams') }}</p>
      <label v-for="p in params ?? []" :key="p.name" class="field" :data-can-param="p.name">
        <span>{{ p.name }}</span>
        <TextInput
          v-if="p.kind === 'text'" :model-value="String(valueOf(p))" maxlength="128" :disabled="busy"
          @update:model-value="value => can.type(p.name, value)"
        />
        <NumberInput
          v-else :model-value="Number(valueOf(p))" :disabled="busy"
          @update:model-value="value => can.type(p.name, value ?? p.value)"
        />
      </label>
    </template>
    <CanSaid v-if="on !== null" />
    <ConfigPage v-if="own.items.length > 0" class="wide own" :page="own" :title="t('can.own')">
      <template #form="{ rows, change, settle }">
        <MoreParams :rows="rows" @change="change" @keep="id => settle(id, 'keep')" @take="id => settle(id, 'take')" />
      </template>
    </ConfigPage>
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's DroneCAN/UAVCAN: the nodes on the vehicle's CAN bus and their parameters; below, the vehicle's own for its
// buses. Leaving the page ends the forwarding of the bus.
import type { CanParam } from '@flight-deck/contract'
import { Button, Checkbox, NumberInput, ProgressBar, Select, TextInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useTools } from '../backend/tools'
import CanSaid from './CanSaid.vue'
import ConfigPage from './ConfigPage.vue'
import MoreParams from './MoreParams.vue'
import PortFields from './PortFields.vue'
import ToolPage from './ToolPage.vue'
import { groupPage } from './groups'

defineProps<{
  /** Its title. */
  title: string
}>()

const HEADS = ['id', 'name', 'health', 'mode', 'uptime', 'software', 'hardware'] as const
const BUSES = ['1', '2'].map(value => ({ value, label: value }))
const { t } = useI18n()
const ways = (['vehicle', 'adapter'] as const).map(value => ({ value, label: t(`can.ways.${value}`) }))
const vehicle = useParams()
const { can } = useTools()
const { on, nodes, node, params, busy, updating, shared } = can
const own = computed(() => groupPage('setup.dronecan', 'ConfigDroneCAN', vehicle.values.value.keys())!)

/**
 * A parameter's value, as typed or as the node has it.
 *
 * @param p the parameter
 * @returns the value
 */
function valueOf(p: CanParam): CanParam['value'] {
  return can.typed.value.get(p.name) ?? p.value
}

onBeforeUnmount(() => {
  // A firmware that is being replaced is not left half there.
  if (on.value !== null && updating.value === undefined) {
    void can.stop()
  }
})
</script>

<style lang="postcss" scoped>
.nodes {
  width: 100%;
  min-height: 160px;
  border: 1px solid var(--color-border-strong);
  border-collapse: collapse;
  text-align: left;

  & thead th {
    height: 2rem;
    font-size: var(--font-size-sm);
    font-weight: 500;
    color: var(--color-text-muted);
    background: var(--color-surface-raised);
  }

  & tbody {
    vertical-align: top;
  }

  & th,
  & td {
    padding: var(--space-1) var(--space-3);
  }
}

.own {
  padding: 0;
  overflow: visible;
}
</style>
