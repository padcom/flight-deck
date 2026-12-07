<template>
  <section class="inspector" :aria-label="t('tools.tab.inspector')">
    <div class="bar">
      <TextInput v-model="query" :placeholder="t('inspector.search')" :aria-label="t('inspector.search')" />
      <span class="note">{{ t('inspector.total', { count: link.messages.value.length, rate: total }) }}</span>
    </div>
    <p v-if="link.messages.value.length === 0" class="note">{{ t('inspector.none') }}</p>
    <ul class="list" data-testid="inspector">
      <li v-for="one in shown" :key="keyOf(one)">
        <button type="button" class="head"
          :aria-expanded="open.has(keyOf(one))" :data-message="one.name" @click="turn(keyOf(one))"
        >
          <span class="from">{{ one.system }}.{{ one.component }}</span>
          <strong>{{ one.name }}</strong>
          <span>{{ t('inspector.rate', { hz: one.hz.toFixed(1) }) }}</span>
          <span class="note">{{ t('inspector.count', { count: one.count }) }}</span>
        </button>
        <div v-if="open.has(keyOf(one))" class="open">
          <CommandButton command="inspect.rate.ask" :args="{ id: one.id }" icon-position="none" />
          <dl>
            <div v-for="[name, value, unit] in one.fields" :key="name"><dt>{{ name }}</dt><dd>{{ value }} {{ unit }}</dd></div>
          </dl>
        </div>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's MAVLink Inspector: the messages of the link, how often each comes, and what the last one says.
import type { HeardMessage } from '@flight-deck/contract'
import { TextInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'

const { t } = useI18n()
const { link } = useTools()
const query = ref('')
const open = ref(new Set<string>())
const wanted = computed(() => query.value.trim().toUpperCase())
const shown = computed(() => link.messages.value.filter(({ name }) => name.includes(wanted.value)))
const total = computed(() => (link.messages.value.reduce((sum, { bytes }) => sum + bytes, 0) / 1000).toFixed(1))

/**
 * What names a kind of message.
 *
 * @param one the kind
 * @returns its name
 */
const keyOf = (one: HeardMessage): string => `${one.system}.${one.component}.${one.id}`

/**
 * Shows what a message says, or hides it.
 *
 * @param key the message
 */
function turn(key: string): void {
  open.value = new Set(open.value.has(key) ? [...open.value].filter(one => one !== key) : [...open.value, key])
}

onMounted(() => link.look(true))
onBeforeUnmount(() => link.look(false))
</script>

<style lang="postcss" scoped>
.inspector {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-4);
}

.bar {
  display: flex;
  gap: var(--space-4);
  align-items: center;
}

.note {
  color: var(--color-text-muted);
}

.list {
  padding: 0;
  margin: 0;
  list-style: none;
}

.head {
  display: grid;
  grid-template-columns: 5em minmax(0, 1fr) 8em 10em;
  gap: var(--space-3);
  align-items: center;
  width: 100%;
  min-height: 44px;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
  border-bottom: 1px solid var(--color-border);
}

.from,
dd {
  font-family: var(--font-mono);
}

.open {
  padding: var(--space-3) var(--space-5);
}

dl {
  columns: 320px auto;
  margin: var(--space-2) 0 0;
}

dl div {
  display: flex;
  gap: var(--space-3);
  justify-content: space-between;
  break-inside: avoid;
}

dt {
  color: var(--color-text-muted);
}

dd {
  margin: 0;
  overflow-wrap: anywhere;
}
</style>
