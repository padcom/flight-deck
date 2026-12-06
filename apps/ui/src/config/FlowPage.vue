<template>
  <ToolPage :title="title" screen="ConfigHWPX4Flow">
    <p class="note">{{ t('flow.help') }}</p>
    <PortFields :port="flow.port.value" :disabled="on" @update:port="port => (flow.port.value = port)" />
    <div class="actions">
      <CommandButton command="flow.start" look="primary" icon-position="none" />
      <CommandButton command="flow.stop" icon-position="none" />
    </div>
    <p role="status" class="note">{{ t(on ? 'flow.on' : 'flow.off') }}</p>
    <canvas v-show="image !== null" ref="canvas" class="picture" role="img" :aria-label="t('flow.picture')" />
  </ToolPage>
</template>

<script setup lang="ts">
// Mission Planner's PX4Flow: what the sensor sees, to focus its lens by. Leaving the page lets it measure again.
import { CommandButton } from '@flight-deck/ui-commands'
import { onBeforeUnmount, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FlowImage } from '@flight-deck/contract'
import { useTools } from '../backend/tools'
import PortFields from './PortFields.vue'
import ToolPage from './ToolPage.vue'

defineProps<{
  /** Its title. */
  title: string
}>()

const { t } = useI18n()
const { flow } = useTools()
const { on, image } = flow
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')

/**
 * Draws a picture.
 *
 * @param target where
 * @param picture the picture
 */
function draw(target: HTMLCanvasElement, picture: FlowImage): void {
  const { width, height, pixels } = picture
  target.width = width
  target.height = height
  const points = [...atob(pixels)].flatMap(c => [c.charCodeAt(0), c.charCodeAt(0), c.charCodeAt(0), 255])
  target.getContext('2d')?.putImageData(new ImageData(Uint8ClampedArray.from(points), width, height), 0, 0)
}

watch(image, now => {
  if (canvas.value !== null && now !== null) {
    draw(canvas.value, now)
  }
})
onBeforeUnmount(() => {
  if (on.value) {
    void flow.stop()
  }
})
</script>

<style lang="postcss" scoped>
.picture {
  width: 400px;
  image-rendering: pixelated;
}
</style>
