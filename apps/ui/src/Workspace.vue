<template>
  <div class="workspace">
    <div>
      <ConnectionBar />
      <ReplayBar />
    </div>
    <!-- Kept while another screen is shown: its panels may be in windows of their own. -->
    <FlightData v-show="screen === 'flight'" />
    <FlightPlanner v-if="screen === 'plan'" :progress="mission.progress.value" />
    <HelpScreen v-else-if="screen === 'help'" :info="info" />
    <ToolsScreen v-else-if="screen === 'tools'" />
    <LogBrowser v-else-if="screen === 'logs'" />
    <ConfigView v-else-if="screen !== 'flight'" :key="screen" :view="screen" :page="page" />
  </div>
  <CommandPalette />
  <CommandKeys :scopes="scopes" />
  <CommandDialogs :dialogs="dialogs" />
  <ToastHost />
</template>

<script setup lang="ts">
// The app once the backend has answered: the vehicle and parameter stores over the backend client, the screen shown (Flight
// Data, Flight Planner, Setup or Config, and the page of the last two, switched by the `nav.*` commands from the connection bar
// and the page trees), the registry with the catalogue, the host the command parts share (the recent list kept in this window's
// storage, the default key bindings, those of the parameter list in its scope while it is shown), the parameter list's own state
// (kept in this window's storage), the questions the registry asks (a confirmation, an asking command's dialog), the toasts, and
// the screen. The frames of the frame path (attitude, position, HUD) are taken off their own port for the HUD and the map to
// draw from.
import { useStorage } from '@vueuse/core'
import { paramProvider } from './commands/paramPalette'
import type { AppInfo } from '@flight-deck/contract'
import type { Port } from '@flight-deck/ipc'
import { type Binding, type Command, CommandRegistry } from '@flight-deck/commands'
import { ToastHost, useToasts } from '@flight-deck/design'
import {
  CommandDialogs, CommandKeys, CommandPalette, createCommandDialogs, createPaletteState, createRecentList, provideCommands,
} from '@flight-deck/ui-commands'
import { computed, defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { provideCalibration } from './backend/calibration'
import type { BackendClient } from './backend/client'
import { provideFirmware } from './backend/firmware'
import { provideFrames } from './backend/frames'
import { createMissionStore } from './backend/mission'
import { provideParams } from './backend/params'
import { provideTools } from './backend/tools'
import { provideVehicle } from './backend/vehicle'
import {
  type FlightContext, PARAMS_SCOPE, PLAN_SCOPE, type Screen, choicesOf, currentOf, prefillOf, registerCatalogue,
} from './commands'
import ConfigView from './config/ConfigView.vue'
import { provideParamList } from './config/paramList'
import { providePropsOff } from './config/motors'
import { browserFiles } from './files'
import ConnectionBar from './flight/ConnectionBar.vue'
import FlightData from './flight/FlightData.vue'
import ReplayBar from './flight/ReplayBar.vue'
import { provideDock } from './flight/dock'
import { providePreflight } from './flight/preflightList'
import { providePressed } from './flight/pressed'
import { provideQuick } from './flight/quick'
import FlightPlanner from './plan/FlightPlanner.vue'
import { provideAreas } from './plan/areas'
import { providePlan } from './plan/state'
import { followPreferences } from './followPreferences'
import HelpScreen from './help/HelpScreen.vue'
import ToolsScreen from './tools/ToolsScreen.vue'
import { provideWarnings, warner } from './flight/warnings'
import { provideTiles } from './map/tiles'
import { providePreferences } from './preferences'
import { provideShortcuts } from './shortcuts'

const props = defineProps<{
  /** The backend client. */
  client: BackendClient
  /** The backend's own words about itself. */
  info: AppInfo
  /** The frame path's port (none: the HUD and the map draw from the reactive state). */
  frames?: Port | null
}>()

/** Where the recent list is kept. */
const RECENT_KEY = 'flight-deck:recent-commands'

const { t } = useI18n()
const say = (key: string, params?: Record<string, unknown>): string => t(key, params ?? {})

/**
 * What this window was given, once and for all.
 *
 * @returns the backend client and the frame path's port
 */
const given = (): { client: BackendClient, port: Port | null } => ({ client: props.client, port: props.frames ?? null })
const { client, port } = given()
const vehicle = provideVehicle(client)
const params = provideParams(client, vehicle.selected)
const calibration = provideCalibration(client, vehicle.state)
const mission = createMissionStore(client)
const firmware = provideFirmware(client)
const tools = provideTools(client)
const frames = provideFrames(port)
const screen = ref<Screen>('flight')
const page = ref<string | null>(null)
const paramList = provideParamList(localStorage)
/** (Only when it is shown: it brings the library that draws the graphs.) */
const LogBrowser = defineAsyncComponent(() => import('./logs/LogBrowser.vue'))
const dock = provideDock(localStorage)
const quick = provideQuick(localStorage)
const pressed = providePressed()
const preflight = providePreflight(
  localStorage,
  ['propellers', 'batterySecured', 'area'].map(name => t(`flight.preflight.${name}`)),
)
const preferences = providePreferences(localStorage)
const warnings = provideWarnings(localStorage)
const tiles = provideTiles(client, preferences.settings)
const mac = navigator.userAgent.includes('Mac')
const shortcuts = provideShortcuts(localStorage, mac)
const propsOff = providePropsOff()
const plan = providePlan()
const areas = provideAreas()
const context: FlightContext = {
  vehicle, params, calibration, mission, firmware, tools, plan, areas, paramList, dock, quick, files: browserFiles(document),
  screen, page, pressed, preflight, preferences, tiles, warnings, shortcuts, propsOff, toasts: useToasts(), say,
}
// The keys of the parameter list, and of the Flight Planner, work while it is shown.
const scopes = computed(() => [
  ...paramList.panes.value === null ? [] : [PARAMS_SCOPE], ...screen.value === 'plan' ? [PLAN_SCOPE] : [],
])
const dialogs = createCommandDialogs<FlightContext>({
  prefill: (command, last, choices) => prefillOf(command, { ...last, ...currentOf(command, context) }, choices),
  choices: command => choicesOf(command, context),
})
const registry = new CommandRegistry<FlightContext>({ context: () => context, confirm: dialogs.confirm, ask: dialogs.ask })
const palette = createPaletteState()
registerCatalogue(registry, palette)
const keptRecent = useStorage(RECENT_KEY, '')
const recent = createRecentList(keptRecent.value, text => {
  keptRecent.value = text
})
shortcuts.use(registry.list() as Command<unknown>[])
// No key runs anything while the new keys of a shortcut are waited for.
const bindings = (): readonly Binding[] => (shortcuts.capturing.value === null ? shortcuts.bindings.value : [])
const stopFollowing = followPreferences(context, rates => client.request('link.rates', rates))
const providers = [paramProvider(context)]
provideCommands<FlightContext>({
  registry, context: () => context, say, recent, palette, bindings, mac, providers: () => providers,
})

const warn = warner(({ text }) => context.toasts.push({ id: `warning.${text}`, severity: 'error', text }))
watch(vehicle.state, state => warn(warnings.value, state))

onBeforeUnmount(() => {
  stopFollowing()
  vehicle.dispose()
  params.dispose()
  calibration.dispose()
  mission.dispose()
  firmware.dispose()
  tools.dispose()
  frames.dispose()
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
