<template>
  <FlightData :info="info" />
  <CommandPalette />
  <CommandKeys />
  <CommandDialogs :dialogs="dialogs" />
  <ToastHost />
</template>

<script setup lang="ts">
// The app once the backend has answered: the vehicle store over the backend client, the registry with the catalogue, the host
// the command parts share (the recent list kept in this window's storage, the default key bindings), the questions the
// registry asks (a confirmation, an asking command's dialog), the toasts, and the screen.
import type { AppInfo } from '@flight-deck/contract'
import { type Command, CommandRegistry, defaultBindings, effectiveBindings } from '@flight-deck/commands'
import { ToastHost, useToasts } from '@flight-deck/design'
import {
  CommandDialogs, CommandKeys, CommandPalette, createCommandDialogs, createPaletteState, createRecentList, provideCommands,
} from '@flight-deck/ui-commands'
import { onBeforeUnmount, provide } from 'vue'
import { useI18n } from 'vue-i18n'
import type { BackendClient } from './backend/client'
import { VEHICLE, createVehicleStore } from './backend/vehicle'
import { type FlightContext, prefillOf, registerCatalogue } from './commands'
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
 * The vehicle store, made once over the client this window was given.
 *
 * @returns the store
 */
function storeOf(): ReturnType<typeof createVehicleStore> {
  return createVehicleStore(props.client)
}

const vehicle = storeOf()
provide(VEHICLE, vehicle)
const context: FlightContext = { vehicle, toasts: useToasts(), say }
const dialogs = createCommandDialogs<FlightContext>({ prefill: prefillOf })
const registry = new CommandRegistry<FlightContext>({ context: () => context, confirm: dialogs.confirm, ask: dialogs.ask })
const palette = createPaletteState()
registerCatalogue(registry, palette)
const recent = createRecentList(localStorage.getItem(RECENT_KEY) ?? undefined, text => localStorage.setItem(RECENT_KEY, text))
const bindings = effectiveBindings(defaultBindings(registry.list() as Command<unknown>[]), {}, new Map())
provideCommands<FlightContext>({
  registry, context: () => context, say, recent, palette, bindings: () => bindings, mac: navigator.userAgent.includes('Mac'),
})

onBeforeUnmount(() => vehicle.dispose())
</script>
