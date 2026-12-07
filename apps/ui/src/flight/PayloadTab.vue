<template>
  <div class="payload-tab">
    <label v-for="axis in AXES" :key="axis.name" class="axis">
      <span>{{ t(`cmd.act.${axis.name}`) }}: {{ angles[axis.name] }}°</span>
      <input v-model.number="angles[axis.name]" type="range" :min="axis.min" :max="axis.max" :data-gimbal="axis.name">
    </label>
    <div class="buttons">
      <CommandButton
        command="vehicle.gimbal" :args="{ ...angles }" :label="t('flight.payload.point')"
        icon-position="none"
      />
      <CommandButton
        command="vehicle.gimbal" :args="{ pitch: 0, yaw: 0 }" :label="t('flight.payload.level')"
        icon-position="none"
      />
      <CommandButton
        command="vehicle.gimbal" :args="{ pitch: -90, yaw: 0 }" :label="t('flight.payload.down')"
        icon-position="none"
      />
      <CommandButton command="vehicle.lookAhead" icon-position="none" />
      <CommandButton command="vehicle.picture" icon-position="none" />
    </div>
  </div>
</template>

<script setup lang="ts">
// The Payload view: where the gimbal points, and the camera.
import { CommandButton } from '@flight-deck/ui-commands'
import { reactive } from 'vue'
import { useI18n } from 'vue-i18n'

const AXES = [{ name: 'pitch', min: -90, max: 45 }, { name: 'yaw', min: -180, max: 180 }] as const
const { t } = useI18n()
const angles = reactive({ pitch: 0, yaw: 0 })
</script>

<style lang="postcss" scoped>
.payload-tab {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-4);
}

.axis {
  display: grid;
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
