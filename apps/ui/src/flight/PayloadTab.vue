<template>
  <div class="payload-tab">
    <label v-for="axis in AXES" :key="axis.name" class="axis">
      <span>{{ t(`cmd.act.${axis.name}`) }}: {{ angles[axis.name] }}°</span>
      <input v-model.number="angles[axis.name]" type="range" :min="axis.min" :max="axis.max" :data-gimbal="axis.name">
    </label>
    <Checkbox v-model="lock">{{ t('cmd.act.lock') }}</Checkbox>
    <div class="buttons">
      <CommandButton
        command="vehicle.gimbal" :args="{ ...angles, lock }" :label="t('flight.payload.point')"
        icon-position="none"
      />
      <CommandButton
        command="vehicle.gimbal" :args="{ pitch: 0, yaw: 0, roll: 0, lock }" :label="t('flight.payload.level')"
        icon-position="none"
      />
      <CommandButton
        command="vehicle.gimbal" :args="{ pitch: -90, yaw: 0, roll: 0, lock }" :label="t('flight.payload.down')"
        icon-position="none"
      />
      <CommandButton command="vehicle.lookAhead" icon-position="none" />
      <CommandButton command="vehicle.picture" icon-position="none" />
      <CommandButton command="vehicle.recordStart" icon-position="none" />
      <CommandButton command="vehicle.recordStop" icon-position="none" />
      <CommandButton
        v-for="(mode, i) in MODES" :key="mode" command="vehicle.mountMode" :args="{ mode: String(i) }"
        :label="t(`cmd.act.mount.${mode}`)" icon-position="none"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
// The Payload view: where the gimbal points, and the camera.
import { CommandButton } from '@flight-deck/ui-commands'
import { Checkbox } from '@flight-deck/design'
import { reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const AXES = [
  { name: 'pitch', min: -90, max: 45 },
  { name: 'yaw', min: -180, max: 180 },
  { name: 'roll', min: -90, max: 90 },
] as const
/** What the mount does, by MAV_MOUNT_MODE. */
const MODES = ['retract', 'neutral', 'aimed', 'radio', 'place', 'vehicle', 'home']
const { t } = useI18n()
const angles = reactive({ pitch: 0, yaw: 0, roll: 0 })
const lock = ref(false)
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
