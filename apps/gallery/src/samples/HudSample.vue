<template>
  <section class="hud-sample">
    <h3>{{ t('samples.hud.title') }}</h3>
    <ul class="hud-states">
      <li v-for="state in states" :key="state.id" :data-state="state.id">
        <Hud :model="state.model" :reconnecting="state.reconnecting" />
        <p class="muted">{{ t(`samples.hud.state.${state.id}`) }}</p>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
// The HUD of @flight-deck/ui-instruments in its states, each drawn from a fixed report: in flight, one value stale, the vehicle
// not heard from, reconnecting, and nothing reported yet.
import { Hud, hudModel } from '@flight-deck/ui-instruments'
import { useI18n } from 'vue-i18n'
import './samples.css'
import { HUD_STATES } from './demoFlight'

const { t } = useI18n()

const states = Object.entries(HUD_STATES).map(([id, state]) => ({
  id,
  model: hudModel(state.input, state.reconnecting),
  reconnecting: state.reconnecting,
}))
</script>
