<template>
  <WizardScreen v-if="open && view === 'wizard'" :page="page" />
  <ConfigView v-else-if="open && view !== 'wizard'" :view="view" :page="page" />
  <form v-else class="locked" data-testid="locked" @submit.prevent="unlock">
    <h2>{{ t('password.title') }}</h2>
    <label>
      <span>{{ t('password.label') }}</span>
      <input v-model="typed" type="password" autocomplete="off" data-testid="password">
    </label>
    <p v-if="wrong" role="alert">{{ t('password.wrong') }}</p>
    <Button type="submit">{{ t('password.open') }}</Button>
  </form>
</template>

<script setup lang="ts">
// Setup, Config and the wizard, behind their password when there is one. It is asked for each time the user comes there.
import { Button } from '@flight-deck/design'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { opens } from '../password'
import { usePreferences } from '../preferences'
import WizardScreen from '../wizard/WizardScreen.vue'
import ConfigView from './ConfigView.vue'
import type { View } from './pages'

defineProps<{
  /** Setup, Config or the wizard. */
  view: View | 'wizard'
  /** The page chosen last, in either tree. */
  page: string | null
}>()

const { t } = useI18n()
const { password } = usePreferences().settings
const typed = ref('')
const wrong = ref(false)
// One that is set here is asked for the next time.
const unlocked = ref(password.value === '')
const open = computed(() => unlocked.value || password.value === '')

/** Opens it, with the password typed. */
async function unlock(): Promise<void> {
  const tried = typed.value
  typed.value = ''
  unlocked.value = await opens(tried, password.value)
  wrong.value = !unlocked.value
}
</script>

<style lang="postcss" scoped>
.locked {
  display: grid;
  gap: var(--space-3);
  align-content: start;
  justify-items: start;
  padding: var(--space-6);
}

.locked label {
  display: grid;
  gap: var(--space-1);
}

.locked input {
  min-width: 32ch;
  padding: var(--space-2);
  color: var(--color-text);
  font: inherit;
  background: var(--color-surface);
  border: 1px solid var(--color-border-strong);
}
</style>
