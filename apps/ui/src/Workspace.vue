<template>
  <div class="workspace">
    <div>
      <ConnectionBar />
      <ReplayBar />
    </div>
    <RouterView v-slot="{ Component, route }">
      <!-- Kept while another screen is shown: its panels may be in windows of their own. -->
      <KeepAlive include="FlightData">
        <component :is="Component" :key="String(route.name)" />
      </KeepAlive>
    </RouterView>
  </div>
  <CommandPalette />
  <CommandKeys :scopes="scopes" />
  <CommandDialogs :dialogs="dialogs" :required="required" />
  <BleChooser />
  <ToastHost />
</template>

<script setup lang="ts">
// The app once the backend has answered: the vehicle and parameter stores over the backend client, the screen shown (Flight
// Data, Flight Planner, Setup or Config, and the page of the last two, switched by the `nav.*` commands from the connection bar
// and the page trees), the registry with the catalogue, the host the command parts share (the recent list kept in this window's
// storage, the default key bindings, those of the parameter list in its scope while it is shown), the parameter list's own state
// (kept in this window's storage), the questions the registry asks (a confirmation, an asking command's dialog), the toasts, and
// the screen. The frames of the frame path (attitude, position, HUD) are taken off their own port for the HUD and the map to
// draw from. The window's title says how the link is.
import { useStorage, useTitle, watchImmediate, until } from '@vueuse/core'
import { paramProvider } from './commands/paramPalette'
import type { AppInfo } from '@flight-deck/contract'
import type { Port } from '@flight-deck/ipc'
import { type Binding, type Command, CommandRegistry } from '@flight-deck/commands'
import { ToastHost, useToasts } from '@flight-deck/design'
import {
  CommandDialogs, CommandKeys, CommandPalette, createCommandDialogs, createPaletteState, createRecentList, provideCommands,
} from '@flight-deck/ui-commands'
import { computed, onBeforeUnmount, watch, ref } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import { provideAppInfo } from './help/appInfo'
import { navigationOf } from './navigation'
import { useI18n } from 'vue-i18n'
import { languageNow, speak } from './i18n'
import { provideCalibration } from './backend/calibration'
import type { BackendClient } from './backend/client'
import { provideFirmware } from './backend/firmware'
import { provideFrames } from './backend/frames'
import { provideMission } from './backend/mission'
import { provideParams } from './backend/params'
import { provideTools } from './backend/tools'
import { provideVehicle } from './backend/vehicle'
import {
  type FlightContext, PARAMS_SCOPE, PLAN_SCOPE, REPLAY_SCOPE, choicesOf, currentOf, prefillOf, registerCatalogue,
} from './commands'
import { provideParamList } from './config/paramList'
import { providePropsOff } from './config/motors'
import { browserFiles } from './files'
import BleChooser from './flight/BleChooser.vue'
import ConnectionBar from './flight/ConnectionBar.vue'
import ReplayBar from './flight/ReplayBar.vue'
import { linkKey, linkParams } from './flight/model'
import { provideArming } from './flight/arming'
import { provideDock } from './flight/dock'
import { homewardAlarms } from './flight/homewardLook'
import { provideHomeward } from './flight/homewardState'
import { providePreflight } from './flight/preflightList'
import { providePressed } from './flight/pressed'
import { followWebLayers } from './map/webLayers'
import { provideLayers } from './map/layers'
import { provideOwnCameras } from './plan/cameras'
import { providePoints } from './flight/points'
import { provideCleared } from './flight/track'
import { provideQuick } from './flight/quick'
import { provideActionsLayout } from './flight/actionsLayout'
import { provideAreas } from './plan/areas'
import { createChecks } from './plan/checks'
import { providePatterns } from './plan/patterns'
import { providePlan } from './plan/state'
import { askedTarget, followConnections } from './connecting'
import { askForDefinitions, quietStart } from './firstStart'
import { followPreferences } from './followPreferences'
import { followVario } from './flight/vario'
import { provideWarnings, warner } from './flight/warnings'
import { provideTiles } from './map/tiles'
import { providePreferences } from './preferences'
import { provideShortcuts } from './shortcuts'
import { provideUpdates } from './updates'
import { createVoice, followVoice } from './voice/voice'
import { provideWizard } from './wizard/state'
import { followWindowMenu } from './windowMenu'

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
 * @returns the backend client, the frame path's port and the backend's words about itself
 */
const given = (): { client: BackendClient, port: Port | null, info: AppInfo } => ({
  client: props.client, port: props.frames ?? null, info: props.info,
})
const { client, port, info } = given()
provideAppInfo(info)
const vehicle = provideVehicle(client)
const params = provideParams(client, vehicle.selected)
const calibration = provideCalibration(client, vehicle.state)
const mission = provideMission(client)
const firmware = provideFirmware(client)
const tools = provideTools(client)
const frames = provideFrames(port)
const navigation = navigationOf(useRouter())
const paramList = provideParamList(localStorage)
const dock = provideDock(localStorage)
const arming = provideArming(vehicle)
const quick = provideQuick(localStorage)
const actions = provideActionsLayout(localStorage)
const pressed = providePressed()
const cleared = provideCleared()
const points = providePoints(localStorage)
const layers = provideLayers(localStorage)
followWebLayers(layers, tools.ground.file)
const cameras = provideOwnCameras(localStorage)
const preflight = providePreflight(
  localStorage,
  ['propellers', 'batterySecured', 'area'].map(name => t(`flight.preflight.${name}`)),
)
const preferences = providePreferences(localStorage)
watch(preferences.settings.language, language => {
  void speak(languageNow(language))
  // The voice speaks the new language too, if it can: what was chosen for it was chosen beside the old one.
  preferences.settings.voiceLanguage.value = ''
})
const homeward = provideHomeward(vehicle, params, preferences.settings.reserve)
const warnings = provideWarnings(localStorage)
const tiles = provideTiles(client, preferences.settings)
const mac = navigator.userAgent.includes('Mac')
const shortcuts = provideShortcuts(localStorage, mac)
const propsOff = providePropsOff()
const wizard = provideWizard(localStorage)
const plan = providePlan()
const areas = provideAreas()
const patterns = providePatterns()
plan.checks.value = createChecks({ plan, areas, params, vehicle, layers })
const updates = provideUpdates(window.flightDeckUpdates)
const context: FlightContext = {
  vehicle, params, calibration, mission, firmware, tools, plan, areas, patterns, paramList, dock, quick, actions,
  files: browserFiles(document),
  ...navigation, pressed, cleared, points, layers, cameras,
  arming, preflight, preferences, tiles, warnings, shortcuts, propsOff, wizard, updates, toasts: useToasts(), say,
}
// The keys of the parameter list, and of the Flight Planner, work while it is shown.
const scopes = computed(() => [
  ...paramList.panes.value === null ? [] : [PARAMS_SCOPE],
  ...navigation.screen.value === 'plan' ? [PLAN_SCOPE] : [],
  ...tools.replay.state.value === null ? [] : [REPLAY_SCOPE],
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
watchImmediate([preferences.settings.trafficAddress, preferences.settings.trafficSend], ([address, send]) => {
  void client.request('traffic.source', { address, send })
})
const stopFollowing = [
  followVario(() => context.preferences.settings.vario.value, () => context.vehicle.state.value.hud?.climb ?? null),
  followPreferences(context, rates => client.request('link.rates', rates)),
  followConnections(
    context, client, localStorage, askedTarget(window.location.search),
  ),
]
const providers = [paramProvider(context)]
provideCommands<FlightContext>({
  registry, context: () => context, say, recent, palette, bindings, mac, providers: () => providers,
})

/** The command that must be answered as the app starts. */
const required = ref<string>()

/** Has the user download the parameter definitions, when there are none. */
async function askFirst(): Promise<void> {
  required.value = 'definitions.download'

  try {
    await askForDefinitions({
      definitions: tools.definitions, free: () => until(dialogs.current).toBeNull(),
      ask: () => registry.invoke('definitions.download.ask'),
    })
  } finally {
    required.value = undefined
  }
}

if (!quietStart(window.location.search)) {
  void askFirst()
}

followWindowMenu(window.flightDeckMenu, () => dock.open.value, say, (id, args) => registry.invoke(id, args))

// How the link is: in the window's title.
useTitle(() => `${t('app.name')} - ${t(linkKey(vehicle.link.value), linkParams(vehicle.link.value))}`)

// A newer version is said once.
watch(updates.state, (now, was) => {
  if (now.kind === 'available' && was.kind !== 'available') {
    context.toasts.push({ id: 'update', severity: 'info', long: true, text: t('updates.found', { version: now.version }) })
  }
})

const voice = createVoice(preferences.settings, () => vehicle.state.value.heartbeat?.armed === true, preferences.spoken)
const warn = warner(({ text, tone = 'error' }) => {
  context.toasts.push({ id: `warning.${text}`, severity: tone, text })
  voice.read(text, 'warning')
})
watch(vehicle.state, state => warn(warnings.value, state))

// That it is time to turn back is said on every screen, once.
const homewardAlarm = computed(() => homewardAlarms(homeward.value, vehicle.state.value).map(({ key }) => key).join())
followVoice(context, homewardAlarm, voice)
watch(homewardAlarm, key => {
  if (key !== '') {
    context.toasts.push({ id: 'homeward', severity: 'error', long: true, text: t(key) })
  }
})

onBeforeUnmount(() => {
  stopFollowing.forEach(stop => stop())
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
