<template>
  <ConfigPage :page="page" :title="title">
    <template #form="{ rows, change, settle }">
      <TuningBoxes
        :layout="LAYOUTS.ConfigAC_Fence" :page="page" :rows="rows"
        @change="change" @keep="id => settle(id, 'keep')" @take="id => settle(id, 'take')"
      />
    </template>
  </ConfigPage>
</template>

<script setup lang="ts">
// Mission Planner's GeoFence: a table of labels and fields.
import { computed } from 'vue'
import { useParams } from '../backend/params'
import ConfigPage from './ConfigPage.vue'
import { describePage } from './descriptor'
import { paramSpecOf } from './specs'
import TuningBoxes from './TuningBoxes.vue'
import { LAYOUTS } from './tuningLayout'

defineProps<{
  /** Its title. */
  title: string
}>()

const params = useParams()
const page = computed(() => describePage(paramSpecOf('ConfigAC_Fence')!, name => params.has(name)))
</script>
