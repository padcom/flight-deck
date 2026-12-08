<template>
  <section class="firmware-page" :aria-label="title" data-screen="ConfigFirmwareManifest">
    <h2 class="title">{{ title }}</h2>
    <p class="note">{{ t('firmware.help') }}</p>
    <Banner tone="warn">{{ t('firmware.backup') }}</Banner>

    <div class="vehicles" role="group" :aria-label="t('firmware.vehicle')">
      <button
        v-for="kind in KINDS" :key="kind" type="button" class="vehicle" :aria-pressed="kind === chosen.vehicle"
        :disabled="firmware.busy() || chosen.file !== null" :data-kind="kind" @click="take(kind)"
      >
        {{ t(`firmware.kind.${kind}`) }}
      </button>
    </div>
    <div class="actions">
      <CommandButton command="firmware.find" look="primary" icon-position="none" />
      <span v-if="loading" class="note" role="status">{{ t('firmware.loading') }}</span>
    </div>
    <p v-if="catalog?.ok === false" class="bad" role="alert" data-testid="firmware-server">
      {{ t(catalog.reasonKey, catalog.reasonParams ?? {}) }}
    </p>

    <fieldset v-if="catalog?.ok === true" class="choice" :disabled="firmware.busy() || chosen.file !== null">
      <label class="field">
        <span>{{ t('firmware.board') }}</span>
        <Select
          :model-value="chosen.platform"
          :options="boardOptions"
          data-testid="firmware-board"
          @update:model-value="platform => firmware.choose({ platform })"
        />
      </label>
      <Checkbox v-if="catalog.likely.length > 0" v-model="everyBoard">{{ t('firmware.everyBoard') }}</Checkbox>
      <p v-if="catalog.sure === null" class="note">{{ t('firmware.boardUnknown') }}</p>
      <label class="field">
        <span>{{ t('firmware.vehicle') }}</span>
        <Select
          :model-value="chosen.vehicle"
          :options="vehicleOptions"
          data-testid="firmware-vehicle"
          @update:model-value="vehicle => firmware.choose({ vehicle: vehicle as FirmwareVehicle })"
        />
      </label>
      <label class="field">
        <span>{{ t('firmware.version') }}</span>
        <Select
          :model-value="chosen.url"
          :options="versionOptions"
          data-testid="firmware-version"
          @update:model-value="url => firmware.choose({ url })"
        />
      </label>
    </fieldset>

    <div class="actions">
      <CommandButton command="firmware.file" icon-position="none" />
      <template v-if="chosen.file !== null">
        <span data-testid="firmware-file">{{ t('firmware.fileChosen', { summary: chosen.file.summary }) }}</span>
        <Button :disabled="firmware.busy()" @click="firmware.choose({ file: null })">{{ t('firmware.noFile') }}</Button>
      </template>
    </div>

    <div class="actions">
      <CommandButton command="firmware.install" look="primary" icon-position="none" />
      <CommandButton v-if="firmware.busy()" command="firmware.cancel" icon-position="none" />
    </div>
    <p class="status" :class="state.phase" data-testid="firmware-status" :data-phase="state.phase" role="status">{{ status }}</p>
    <ProgressBar v-if="writing" :value="state.progress" :label="t('firmware.progress')" />
    <details>
      <summary>{{ t('firmware.rare') }}</summary>
      <p class="note">{{ t('firmware.dfuHelp') }}</p>
      <CommandButton command="vehicle.dfu" icon-position="none" />
      <CommandButton command="firmware.dfu" icon-position="none" />
      <p class="note">{{ t('firmware.defaultsHelp') }}</p>
      <CommandButton command="firmware.defaults" icon-position="none" />
      <p class="note">{{ t('firmware.bootloaderHelp') }}</p>
      <CommandButton command="vehicle.bootloader" icon-position="none" />
    </details>
    <Banner v-if="state.phase === 'failed' && state.erased" tone="error">{{ t('firmware.erased') }}</Banner>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Install Firmware (ConfigFirmwareManifest; the legacy page is the same here): the board (the one connected
// or plugged in is found by itself), the kind of vehicle and the version, from ArduPilot's server; or an .apj file. The buttons
// are commands (commands/firmware.ts); the backend writes (firmware.*).
import type { FirmwareBoard, FirmwareRelease, FirmwareVehicle } from '@flight-deck/contract'
import { Banner, Button, Checkbox, ProgressBar, Select } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useFirmware } from '../backend/firmware'

defineProps<{
  /** Its title. */
  title: string
}>()

const { t } = useI18n()
const firmware = useFirmware()
const { state, catalog, loading, chosen, releases } = firmware
const everyBoard = ref(false)
const run = useCommandRunner()

/** The kinds of vehicle that are shown at once, as Mission Planner shows them. */
const KINDS: readonly FirmwareVehicle[] = ['Rover', 'Plane', 'Copter', 'Heli', 'Sub', 'AntennaTracker']

/**
 * Takes a kind of vehicle, and asks what there is for it if that was not asked yet.
 *
 * @param vehicle the kind
 */
async function take(vehicle: FirmwareVehicle): Promise<void> {
  await firmware.choose({ vehicle })

  if (catalog.value?.ok !== true) {
    await run('firmware.find')
  }
}

/** What there is, once the server said. */
const found = computed<{ boards: FirmwareBoard[], likely: string[] }>(() => (
  catalog.value?.ok === true ? catalog.value : { boards: [], likely: [] }
))
/** The boards offered: those that fit what is plugged in, or every one. */
const boards = computed(() => {
  const { boards: all, likely } = found.value

  return everyBoard.value || likely.length === 0 ? all : all.filter(b => likely.includes(b.platform))
})
const boardOptions = computed(() => [
  ...chosen.value.platform === '' ? [{ value: '', label: t('firmware.chooseBoard') }] : [],
  ...boards.value.map(({ platform }) => ({ value: platform, label: platform })),
])
const vehicleOptions = computed(() => {
  const kinds = boards.value.find(b => b.platform === chosen.value.platform)?.vehicles ?? [chosen.value.vehicle]

  return kinds.map(kind => ({ value: kind, label: t(`firmware.kind.${kind}`) }))
})

/**
 * A version's words.
 *
 * @param release the version
 * @returns the words
 */
function versionLabel(release: FirmwareRelease): string {
  return t(`firmware.channel.${release.official ? 'official' : release.channel}`, { version: release.version })
}

const versionOptions = computed(() => (releases.value.length === 0
  ? [{ value: '', label: t(chosen.value.platform === '' ? 'firmware.boardFirst' : 'firmware.noVersion') }]
  : releases.value.map(release => ({ value: release.url, label: versionLabel(release) }))))
const writing = computed(() => ['erase', 'write', 'verify'].includes(state.value.phase))
const status = computed(() => {
  const { phase, reasonKey, reasonParams, progress } = state.value
  const why = reasonKey === undefined ? '' : t(reasonKey, reasonParams ?? {})

  return t(`firmware.phase.${phase}`, { why, pct: Math.round(progress * 100) })
})
</script>

<style lang="postcss" scoped>
.firmware-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-height: 0;
  padding: var(--space-4) var(--space-6);
  overflow: auto;
}

.firmware-page > * {
  max-width: 760px;
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.note {
  margin: 0;
  color: var(--color-text-muted);
}

.vehicles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: var(--space-2);
}

.vehicle {
  min-height: 72px;
  padding: var(--space-2);
  font: inherit;
  font-weight: 500;
  color: var(--color-text);
  cursor: pointer;
  background: var(--color-surface-raised);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
}

.vehicle:hover:enabled {
  border-color: var(--color-accent);
}

.vehicle[aria-pressed='true'] {
  background: var(--color-accent-soft);
  border-color: var(--color-accent);
}

.vehicle:disabled {
  cursor: default;
  opacity: 0.5;
}

.choice {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: 0;
  margin: 0;
  border: 0;
}

.field {
  display: grid;
  grid-template-columns: 10em minmax(0, 320px);
  gap: var(--space-3);
  align-items: center;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.status {
  margin: 0;
}

.status.done {
  color: var(--color-ok);
}

.bad,
.status.failed {
  color: var(--color-error);
}
</style>
