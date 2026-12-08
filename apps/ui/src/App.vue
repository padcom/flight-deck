<template>
  <Workspace v-if="state.kind === 'ready'" :client="state.client" :info="state.info" :frames="state.frames" />
  <main v-else class="shell">
    <h1 class="title">{{ t('app.name') }}</h1>
    <p v-if="state.kind === 'connecting'" class="status">{{ t('app.connecting') }}</p>
    <p v-else-if="state.kind === 'none'" class="status" role="alert">{{ t('app.noBackend') }}</p>
    <p v-else class="status" role="alert">{{ t('app.wrongContract', { backend: state.backend, ui: CONTRACT_VERSION }) }}</p>
  </main>
</template>

<script setup lang="ts">
// The window: it waits for the backend's ports (the contract's and the frame path's), checks that the backend speaks this
// contract, and then shows the app.
import { type AppInfo, CONTRACT_VERSION } from '@flight-deck/contract'
import type { Port } from '@flight-deck/ipc'
import { onMounted, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import Workspace from './Workspace.vue'
import { type BackendClient, createBackendClient } from './backend/client'
import type { BackendPorts } from './backend/connect'

type State
  = | { kind: 'connecting' }
    | { kind: 'none' }
    | { kind: 'wrong-contract', backend: number }
    | { kind: 'ready', client: BackendClient, info: AppInfo, frames: Port | null }

const props = defineProps<{
  /** The backend's ports, once they come (null: none did). */
  ports: Promise<BackendPorts | null>
}>()

const { t } = useI18n()
const state = shallowRef<State>({ kind: 'connecting' })

onMounted(async () => {
  const ports = await props.ports
  if (ports === null) {
    state.value = { kind: 'none' }

    return
  }
  const client = createBackendClient(ports.port)
  const info = await client.request('app.info')
  state.value = info.contract === CONTRACT_VERSION
    ? { kind: 'ready', client, info, frames: ports.frames }
    : { kind: 'wrong-contract', backend: info.contract }
})
</script>

<style lang="postcss">
html,
body,
#app {
  height: 100%;
  margin: 0;
  overflow: hidden;
}
</style>

<style lang="postcss" scoped>
.shell {
  padding: var(--space-8);
}

.title {
  margin: 0 0 var(--space-2);
  font-size: var(--font-size-xl);
  font-weight: 600;
}

.status {
  margin: 0;
  color: var(--color-text-muted);
}
</style>
