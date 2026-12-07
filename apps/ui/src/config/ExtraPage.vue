<template>
  <ConfigPage :page="form" :title="title">
    <component :is="extra" v-bind="extraProps" />
  </ConfigPage>
</template>

<script setup lang="ts">
// A page that is a form of parameters with something of its own over it.
import { type Component, computed } from 'vue'
import { useParams } from '../backend/params'
import ConfigPage from './ConfigPage.vue'
import type { PageDescriptor } from './descriptor'
import { pageForm } from './forms'

const props = defineProps<{
  /** Its title. */
  title: string
  /** The page. */
  page: string
  /** Mission Planner's name of it. */
  screen: string
  /** What is over the form. */
  extra: Component
  /** Its props. */
  extraProps?: Record<string, unknown>
}>()

const params = useParams()
const form = computed<PageDescriptor>(() => pageForm(props.page, props.screen, params)
  ?? { screen: props.screen, items: [], actions: [] })
</script>
