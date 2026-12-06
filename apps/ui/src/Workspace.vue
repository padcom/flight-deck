<template>
  <div class="workspace">
    <ConnectionBar :info="info" />
    <FlightData v-if="screen === 'flight'" />
    <ConfigView v-else :key="screen" :view="screen" :page="page" />
  </div>
  <CommandPalette />
  <CommandKeys :scopes="scopes" />
  <CommandDialogs :dialogs="dialogs" />
  <ToastHost />
</template>

<script setup lang="ts">
// The app once the backend has answered: the vehicle and parameter stores over the backend client, the screen shown (Flight Data,
// Setup or Config, and the page of the last two, switched by the `nav.*` commands from the connection bar and the page trees),
// the registry with the catalogue, the host the command parts share (the recent list kept in this window's storage, the default
// key bindings, those of the parameter list in its scope while it is shown), the parameter list's own state (kept in this
// window's storage), the questions the registry asks (a confirmation, an asking command's dialog), the toasts, and the screen.
import type { AppInfo } from '@flight-deck/contract'
import { type Command, CommandRegistry, defaultBindings, effectiveBindings } from '@flight-deck/commands'
import { ToastHost, useToasts } from '@flight-deck/design'
import {
  CommandDialogs, CommandKeys, CommandPalette, createCommandDialogs, createPaletteState, createRecentList, provideCommands,
} from '@flight-deck/ui-commands'
import { computed, onBeforeUnmount, provide, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { BackendClient } from './backend/client'
import { PARAMS, createParamStore } from './backend/params'
import { VEHICLE, createVehicleStore } from './backend/vehicle'
import { type FlightContext, PARAMS_SCOPE, type Screen, choicesOf, prefillOf, registerCatalogue } from './commands'
import ConfigView from './config/ConfigView.vue'
import { PARAM_LIST, createParamListState } from './config/paramList'
import { browserFiles } from './files'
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
const page = ref<string | null>(null)
const paramList = createParamListState(localStorage)
provide(PARAM_LIST, paramList)
const context: FlightContext = {
  vehicle, params, paramList, files: browserFiles(document), screen, page, toasts: useToasts(), say,
}
// The keys of the parameter list work while it is shown.
const scopes = computed(() => (paramList.panes.value === null ? [] : [PARAMS_SCOPE]))
const dialogs = createCommandDialogs<FlightContext>({ prefill: prefillOf, choices: command => choicesOf(command, context) })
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
