<template>
  <!-- "Modified from default": off (and saying why) while the firmware's defaults are not known. -->
  <div class="modified-filter" :title="available ? undefined : t('forms.params.modified.unknown')">
    <Checkbox
      v-model="on"
      class="modified-only"
      :disabled="!available"
      :aria-description="available ? undefined : t('forms.params.modified.unknown')"
    >
      {{ t('forms.params.modified.label') }}
    </Checkbox>
  </div>
</template>

<script setup lang="ts">
// The filter that lists only the parameters whose value is not the firmware's default, from Drone Configurator (MIT). It narrows
// a search too. Without the defaults (the app says whether it has them) it is off. The choice is the caller's (`v-model`).
import { Checkbox } from '@flight-deck/design'
import { useI18n } from 'vue-i18n'

defineProps<{
  /** Whether the firmware's defaults are known, so that the filter can be used. */
  available: boolean
}>()

/** Whether the filter is on. */
const on = defineModel<boolean>({ default: false })

const { t } = useI18n()
</script>
