<template>
  <section class="user-params" :aria-label="title" data-screen="ConfigUserDefined">
    <p class="note">{{ t('userParams.help') }}</p>
    <label class="search">
      <span>{{ t('userParams.search') }}</span>
      <TextInput v-model="query" mono data-testid="user-params-search" />
    </label>
    <ul v-if="matches.length > 0" class="names" data-testid="user-params-matches">
      <li v-for="name in matches" :key="name">
        <Button :aria-label="t('userParams.add', { name })" :data-add="name" @click="toggle(name)">{{ name }}</Button>
      </li>
    </ul>
    <p v-else-if="query.trim() !== ''" class="note">{{ t('userParams.noMatch') }}</p>
    <p v-if="own.length === 0" class="note" data-testid="user-params-none">{{ t('userParams.none') }}</p>
    <ul v-else class="names" :aria-label="t('userParams.chosen')">
      <li v-for="name in own" :key="name">
        <Button :aria-label="t('userParams.remove', { name })" :data-remove="name" @click="toggle(name)">{{ name }} ×</Button>
      </li>
    </ul>
    <Banner v-if="missing.length > 0" tone="warn">{{ t('userParams.missing', { names: missing.join(', ') }) }}</Banner>
  </section>
  <ConfigPage v-if="form.items.length > 0" :page="form" :title="t('userParams.fields')" />
</template>

<script setup lang="ts">
// Mission Planner's User Params: a page of the parameters the user chooses (kept in this window's storage), each a field. A
// chosen parameter the connected vehicle doesn't have stays chosen, and is named.
import { Banner, Button, TextInput } from '@flight-deck/design'
import { useCommandRunner } from '@flight-deck/ui-commands'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import ConfigPage from './ConfigPage.vue'
import type { PageDescriptor } from './descriptor'
import { useParamList } from './paramList'
import { matching } from './userParams'

defineProps<{
  /** Its title. */
  title: string
}>()

const { t } = useI18n()
const run = useCommandRunner()
const params = useParams()
const { own } = useParamList()
const query = ref('')
const matches = computed(() => matching(query.value, [...params.values.value.keys()], own.value))
const missing = computed(() => own.value.filter(name => !params.has(name)))
const form = computed<PageDescriptor>(() => ({
  screen: 'ConfigUserDefined', actions: [],
  items: own.value.filter(name => params.has(name)).map(name => ({ kind: 'param', id: name, control: name })),
}))

/**
 * Adds a parameter to the page, or takes it out.
 *
 * @param name the parameter
 */
function toggle(name: string): void {
  void run('params.own', { name })
}
</script>

<style lang="postcss" scoped>
.user-params {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-6) 0;
}

.note {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.search {
  display: grid;
  gap: var(--space-1);
  max-width: 320px;
}

.names {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding: 0;
  margin: 0;
  list-style: none;
}
</style>
