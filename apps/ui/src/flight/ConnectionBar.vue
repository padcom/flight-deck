<template>
  <header class="connection-bar">
    <nav class="menu" :aria-label="t('app.screens')">
      <CommandButton v-for="(icon, name) in SCREENS" :key="name" :command="`nav.${name}`" look="plain" icon-position="none">
        <img :src="icon" alt="">
      </CommandButton>
    </nav>
    <label v-if="vehicles.length > 1" class="vehicles">
      <span class="vehicles-label">{{ t('flight.vehicles.label') }}</span>
      <Select
        data-testid="vehicle-select"
        :model-value="String(selected ?? '')"
        :options="choices"
        @update:model-value="value => run('vehicle.select', { system: Number(value) }, 'control')"
      />
    </label>
    <div class="menu">
      <CommandButton v-for="(icon, id) in links" :key="id" :command="id" look="plain" icon-position="none">
        <img :src="icon" alt="">
      </CommandButton>
    </div>
  </header>
</template>

<script setup lang="ts">
// The bar above every screen, as Mission Planner's menu looks (its icons): the screens at the left, and at the right the vehicle
// the requests act on when more than one is heard (choosing one runs `vehicle.select`) and what connects or disconnects. All
// are commands. How the link is, is in the window's title (Workspace.vue).
import { Select } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import config from '../assets/menu/config.png'
import connect from '../assets/menu/connect.png'
import disconnect from '../assets/menu/disconnect.png'
import flight from '../assets/menu/flight.png'
import help from '../assets/menu/help.png'
import logs from '../assets/menu/logs.svg'
import plan from '../assets/menu/plan.png'
import setup from '../assets/menu/setup.png'
import simulator from '../assets/menu/simulator.png'
import tools from '../assets/menu/tools.png'
import wizard from '../assets/menu/wizard.svg'
import { vehicleChoice } from './model'

/** The screens' icons, by the command that shows each (`nav.<name>`). */
const SCREENS = { flight, plan, setup, config, wizard, tools, logs, help }

/** The icons of the commands that connect, and of the one that disconnects. */
const CONNECT = { 'link.connect-sim': simulator, 'link.connect.ask': connect }
const DISCONNECT = { 'link.disconnect': disconnect }

const { t } = useI18n()
const { link, vehicles, selected } = useVehicle()
const run = useCommandRunner()
// There is one connection at a time: what connects is there while there is none, what disconnects while there is one.
const links = computed(() => (['disconnected', 'failed'].includes(link.value.kind) ? CONNECT : DISCONNECT))
const choices = computed(() => vehicles.value.map(v => {
  const { key, params } = vehicleChoice(v)

  return { value: String(v.system), label: t(key, params) }
}))
</script>

<style lang="postcss" scoped>
.connection-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  padding: 0 var(--space-2);
  background: #1b1a18 url('../assets/menu/background.jpg');
  border-bottom: 1px solid #94c11f;
}

.menu {
  display: flex;
}

.menu:first-child {
  margin-right: auto;
}

.menu :deep(button) {
  display: flex;
  flex-direction: column-reverse;
  gap: 2px;
  align-items: center;
  justify-content: flex-start;
  min-width: 4.6rem;
  padding: 5px var(--space-2) 4px;
  font: inherit;
  font-size: 11px;
  font-weight: 500;
  color: #e3e3e3;
  text-transform: uppercase;
  white-space: nowrap;
  cursor: pointer;
  background: none;
  border: 0;
}

.menu :deep(img) {
  height: 34px;
}

.menu :deep(button:hover),
.menu :deep(button[aria-current='page']) {
  background: rgb(148 193 31 / 22%);
}

.menu :deep(button[aria-current='page']) {
  box-shadow: inset 0 -3px #94c11f;
}

.menu :deep(button:focus-visible) {
  outline: 2px solid #94c11f;
  outline-offset: -2px;
}

.menu :deep(button[aria-disabled='true']) {
  cursor: not-allowed;
  background: none;
  opacity: 0.4;
}

.vehicles {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  margin-right: var(--space-2);
}

.vehicles-label {
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}
</style>
