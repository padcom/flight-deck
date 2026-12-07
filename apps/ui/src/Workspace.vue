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
import { paramProvider } from './commands/paramPalette'
import type { AppInfo } from '@flight-deck/contract'
import type { Port } from '@flight-deck/ipc'
import { type Binding, type Command, CommandRegistry } from '@flight-deck/commands'
import { ToastHost, useToasts } from '@flight-deck/design'
import {
  CommandDialogs, CommandKeys, CommandPalette, createCommandDialogs, createPaletteState, createRecentList, provideCommands,
} from '@flight-deck/ui-commands'
import { computed, defineAsyncComponent, onBeforeUnmount, provide, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { CALIBRATION, type CalibrationStore, createCalibrationStore } from './backend/calibration'
import type { BackendClient } from './backend/client'
import { FIRMWARE, type FirmwareStore, createFirmwareStore } from './backend/firmware'
import { FRAMES, type FrameStore, createFrameStore } from './backend/frames'
import { type MissionStore, createMissionStore } from './backend/mission'
import { PARAMS, type ParamStore, createParamStore } from './backend/params'
import { TOOLS, createToolsStore } from './backend/tools'
import { VEHICLE, type VehicleStore, createVehicleStore } from './backend/vehicle'
import {
  type FlightContext, PARAMS_SCOPE, PLAN_SCOPE, type Screen, choicesOf, currentOf, prefillOf, registerCatalogue,
} from './commands'
import ConfigView from './config/ConfigView.vue'
import { PARAM_LIST, createParamListState } from './config/paramList'
import { PROPS_OFF } from './config/motors'
import { browserFiles } from './files'
import ConnectionBar from './flight/ConnectionBar.vue'
import FlightData from './flight/FlightData.vue'
import ReplayBar from './flight/ReplayBar.vue'
import { DOCK, createDockState } from './flight/dock'
import { PREFLIGHT, createPreflightList } from './flight/preflightList'
import { PRESSED } from './flight/pressed'
import { QUICK, createQuickState } from './flight/quick'
import FlightPlanner from './plan/FlightPlanner.vue'
import { AREAS, createAreasState } from './plan/areas'
import { PLAN, createPlanState } from './plan/state'
import { followPreferences } from './followPreferences'
import HelpScreen from './help/HelpScreen.vue'
import ToolsScreen from './tools/ToolsScreen.vue'
import { WARNINGS, createWarnings, warner } from './flight/warnings'
import { TILES, createTiles } from './map/tiles'
import { PREFERENCES, createPreferences } from './preferences'
import { SHORTCUTS, createShortcuts } from './shortcuts'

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
 * The vehicle, parameter and calibration stores, made once over the client this window was given.
 *
 * @returns the stores
 */
function storesOf(): [VehicleStore, ParamStore, CalibrationStore, MissionStore, FirmwareStore] {
  const vehicleStore = createVehicleStore(props.client)

  const paramStore = createParamStore(props.client, vehicleStore.selected)

  return [
    vehicleStore,
    paramStore,
    createCalibrationStore(props.client, vehicleStore.state),
    createMissionStore(props.client),
    createFirmwareStore(props.client),
  ]
}

const [vehicle, params, calibration, mission, firmware] = storesOf()
provide(VEHICLE, vehicle)
provide(PARAMS, params)
provide(CALIBRATION, calibration)
provide(FIRMWARE, firmware)

/**
 * The tools, made once over the client this window was given.
 *
 * @returns the tools
 */
const toolsOf = (): ReturnType<typeof createToolsStore> => createToolsStore(props.client)
const tools = toolsOf()
provide(TOOLS, tools)

/**
 * The frame store, made once over the frame port this window was given.
 *
 * @returns the store
 */
function framesOf(): FrameStore {
  return createFrameStore(props.frames ?? null)
}

const frames = framesOf()
provide(FRAMES, frames)
const screen = ref<Screen>('flight')
const page = ref<string | null>(null)
const paramList = createParamListState(localStorage)
provide(PARAM_LIST, paramList)
/** (Only when it is shown: it brings the library that draws the graphs.) */
const LogBrowser = defineAsyncComponent(() => import('./logs/LogBrowser.vue'))
const dock = createDockState(localStorage)
provide(DOCK, dock)
const quick = createQuickState(localStorage)
provide(QUICK, quick)
const pressed = ref<{ lat: number, lon: number } | null>(null)
provide(PRESSED, pressed)
const preflight = createPreflightList(
  localStorage,
  ['propellers', 'batterySecured', 'area'].map(name => t(`flight.preflight.${name}`)),
)
provide(PREFLIGHT, preflight)
const preferences = createPreferences(localStorage)
/**
 * What the tiles need of the client.
 *
 * @returns it
 */
const clientParts = (): Pick<BackendClient, 'request'> => props.client
provide(PREFERENCES, preferences)
const warnings = createWarnings(localStorage)
provide(WARNINGS, warnings)
const tiles = createTiles(clientParts(), preferences.settings)
provide(TILES, tiles)
const mac = navigator.userAgent.includes('Mac')
const shortcuts = createShortcuts(localStorage, mac)
provide(SHORTCUTS, shortcuts)
const propsOff = ref(false)
provide(PROPS_OFF, propsOff)
const plan = createPlanState()
provide(PLAN, plan)
const areas = createAreasState()
provide(AREAS, areas)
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
const recent = createRecentList(localStorage.getItem(RECENT_KEY) ?? undefined, text => localStorage.setItem(RECENT_KEY, text))
shortcuts.use(registry.list() as Command<unknown>[])
// No key runs anything while the new keys of a shortcut are waited for.
const bindings = (): readonly Binding[] => (shortcuts.capturing.value === null ? shortcuts.bindings.value : [])
const stopFollowing = followPreferences(context, rates => props.client.request('link.rates', rates))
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
