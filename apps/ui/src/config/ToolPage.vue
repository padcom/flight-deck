<template>
  <section class="tool-page" :aria-label="title" :data-screen="screen">
    <h2 class="title">{{ title }}</h2>
    <slot />
  </section>
</template>

<script setup lang="ts">
// The frame of a tool's page: its title, and what is in it one below the other. Inside, `.note` is muted text, `.actions` a row
// of buttons, `.field` a label with its
// field, and what is `.wide` has all the room.
defineProps<{
  /** Its title. */
  title: string
  /** Mission Planner's name of the page. */
  screen: string
}>()
</script>

<style lang="postcss" scoped>
.tool-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-height: 0;
  padding: var(--space-4) var(--space-6);
  overflow: auto;
}

.tool-page > :deep(*) {
  flex-shrink: 0;
  max-width: 760px;
}

.tool-page > :deep(.wide) {
  max-width: 1200px;
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.tool-page :deep(.note) {
  margin: 0;
  color: var(--color-text-muted);
}

.tool-page :deep(.actions) {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.tool-page :deep(.field) {
  display: grid;
  grid-template-columns: 10em minmax(0, 320px);
  gap: var(--space-3);
  align-items: center;
}
</style>
