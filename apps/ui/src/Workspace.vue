<template>
  <div class="workspace">
    <ConnectionBar :info="info" />
    <FlightData v-if="screen === 'flight'" />
    <ConfigView v-else />
  </div>
  <CommandPalette />
  <CommandKeys />
  <CommandDialogs :dialogs="dialogs" />
  <ToastHost />
</template>

<script setup lang="ts">
// The app once the backend has answered: the vehicle and parameter stores over the backend client, the screen shown (Flight Data
// or Setup, switched by the `nav.*` commands from the connection bar), the registry with the catalogue, the host
// the command parts share (the recent list kept in this window's storage, the default key bindings), the questions the
// registry asks (a confirmation, an asking command's dialog), the toasts, and the screen.
import type { AppInfo } from '@flight-deck/contract'
import { type Command, CommandRegistry, defaultBindings, effectiveBindings } from '@flight-deck/commands'
import { ToastHost, useToasts } from '@flight-deck/design'
import {
  CommandDialogs, CommandKeys, CommandPalette, createCommandDialogs, createPaletteState, createRecentList, provideCommands,
} from '@flight-deck/ui-commands'
import { onBeforeUnmount, provide, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { BackendClient } from './backend/client'
import { PARAMS, createParamStore } from './backend/params'
import { VEHICLE, createVehicleStore } from './backend/vehicle'
import { type FlightContext, type Screen, prefillOf, registerCatalogue } from './commands'
import ConfigView from './config/ConfigView.vue'
import ConnectionBar from './flight/ConnectionBar.vue'
import FlightData from './flight/FlightData.vue'

const props = defineProps<{
  /** The backend client. */
  client: BackendClient
  /** The backend's own words about itself. */
  info: AppInfo
}>()

/** Where the recent list is kept. */
const RECENT_KEY = 'flight-deck:recent-commands'

const { t } = useI18n()
const say = (key: string, params?: Record<string, unknown>): string => t(key, params ?? {})

/**
 * The vehicle and parameter stores, made once over the client this window was given.
 *
 * @returns the stores
 */
function storesOf(): [ReturnType<typeof createVehicleStore>, ReturnType<typeof createParamStore>] {
  return [createVehicleStore(props.client), createParamStore(props.client)]
}

const [vehicle, params] = storesOf()
provide(VEHICLE, vehicle)
provide(PARAMS, params)
const screen = ref<Screen>('flight')
const context: FlightContext = { vehicle, params, screen, toasts: useToasts(), say }
const dialogs = createCommandDialogs<FlightContext>({ prefill: prefillOf })
const registry = new CommandRegistry<FlightContext>({ context: () => context, confirm: dialogs.confirm, ask: dialogs.ask })
const palette = createPaletteState()
registerCatalogue(registry, palette)
const recent = createRecentList(localStorage.getItem(RECENT_KEY) ?? undefined, text => localStorage.setItem(RECENT_KEY, text))
const bindings = effectiveBindings(defaultBindings(registry.list() as Command<unknown>[]), {}, new Map())
provideCommands<FlightContext>({
  registry, context: () => context, say, recent, palette, bindings: () => bindings, mac: navigator.userAgent.includes('Mac'),
})

onBeforeUnmount(() => {
  vehicle.dispose()
  params.dispose()
})
</script>

<style lang="postcss" scoped>
.workspace {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  height: 100vh;
  overflow: hidden;
}
</style>
