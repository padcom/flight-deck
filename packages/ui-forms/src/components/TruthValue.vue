<template>
  <div class="truth" :class="[state, status?.level, { hatched }]" :data-state="state">
    <div class="head">
      <span class="label">{{ label }}</span>
      <span v-if="note" class="note">{{ note }}</span>
    </div>
    <div class="value">
      <template v-if="reported">
        {{ value }}
        <span v-if="status" class="status"><Icon name="warning" />{{ status.word }}</span>
      </template>
      <template v-else>
        <span aria-hidden="true">{{ t('forms.truth.never') }}</span>
        <span class="visually-hidden">{{ t('forms.truth.notReported') }}</span>
      </template>
    </div>
    <div v-if="help" class="help">{{ help }}</div>
  </div>
</template>

<script setup lang="ts">
// A value from the vehicle with the truth about it, in five states that always say so in words (and the stale ones with a
// pattern): live (reported within 3 s), stale (older), last heard (the link is lost: kept, not current), never reported
// (a dash, never a made-up zero) and a verified write (success only once the vehicle has read the value back). A value that is
// reported but not good (a weak link) says so with an icon and a word beside it, never by colour alone.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Icon } from '@flight-deck/design'

const props = defineProps<{
  /** What the value is ("BATTERY"). */
  label: string
  /** Which of the five it is in. */
  state: 'live' | 'stale' | 'last-heard' | 'never' | 'verified'
  /** The value as it is to be read, with its unit. Ignored when it was never reported. */
  value?: string | undefined
  /** How old a stale value is, in milliseconds. */
  ageMs?: number | undefined
  /** A line under the value (what the state means, or the field's own help). */
  help?: string | undefined
  /** A reported value that is not good: `warn` or `error`, and the word that says so. */
  status?: { level: 'warn' | 'error', word: string } | undefined
}>()

const { t } = useI18n()

const hatched = computed(() => props.state === 'stale' || props.state === 'last-heard')

/**
 * Whether there is a value to show. When there is not (never reported, or no value in any state) it is a dash for the
 * eye and "not reported" for a screen reader, which can skip a lone dash and would then say only the label; whatever
 * value was passed with the state `never` is ignored (nothing is made up).
 */
const reported = computed(() => props.state !== 'never' && props.value !== undefined)

/** The words of the states that have a fixed note (a stale value's has its age in it; a live or unreported one has none). */
const NOTES: Partial<Record<typeof props.state, string>> = {
  'last-heard': 'forms.truth.lastHeard',
  'verified': 'forms.truth.verified',
}

/**
 * The note of a stale value: how old it is, when that is known.
 *
 * @returns the words
 */
function staleNote(): string {
  const age = props.ageMs

  return age === undefined ? t('forms.truth.staleNoAge') : t('forms.truth.stale', { seconds: Math.round(age / 1000) })
}

/** The words that say which state it is in, for the states that are not plain. */
const note = computed(() => {
  if (props.state === 'stale') {
    return staleNote()
  }
  const key = NOTES[props.state]

  return key ? t(key) : ''
})
</script>
