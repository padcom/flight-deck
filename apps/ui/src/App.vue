<template>
  <main class="shell">
    <h1 class="title">{{ t('app.name') }}</h1>
    <p v-if="state.kind === 'connecting'" class="status">{{ t('app.connecting') }}</p>
    <p v-else-if="state.kind === 'none'" class="status" role="alert">{{ t('app.noBackend') }}</p>
    <p v-else-if="state.kind === 'wrong-contract'" class="status" role="alert">
      {{ t('app.wrongContract', { backend: state.backend, ui: CONTRACT_VERSION }) }}
    </p>
    <p v-else class="status" data-testid="backend-info">
      {{ t('app.backend', { version: state.info.version, platform: state.info.platform, arch: state.info.arch }) }}
    </p>
  </main>
</template>

<script setup lang="ts">
import { CONTRACT_VERSION, type AppInfo } from '@flight-deck/contract'
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { createBackendClient } from './backend/client'
import { waitForBackendPort } from './backend/connect'

type State
  = | { kind: 'connecting' }
    | { kind: 'none' }
    | { kind: 'wrong-contract', backend: number }
    | { kind: 'ready', info: AppInfo }

const { t } = useI18n()
const state = ref<State>({ kind: 'connecting' })

onMounted(async () => {
  const port = await waitForBackendPort(window)
  if (port === null) {
    state.value = { kind: 'none' }

    return
  }
  const info = await createBackendClient(port).request('app.info')
  state.value = info.contract === CONTRACT_VERSION ? { kind: 'ready', info } : { kind: 'wrong-contract', backend: info.contract }
})
</script>

<style lang="postcss">
html, body {
  margin: 0;
  height: 100%;
  background: #0a0f14;
  color: #e8eef4;
  font-family: system-ui, sans-serif;
}
</style>

<style lang="postcss" scoped>
.shell {
  padding: 32px;
}

.title {
  margin: 0 0 8px;
  font-size: 26px;
  font-weight: 600;
}

.status {
  margin: 0;
  color: #a9b8c5;
}
</style>
