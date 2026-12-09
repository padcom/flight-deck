<template>
  <section class="osd-page" :aria-label="title" data-screen="ConfigOSD">
    <header class="head">
      <h2 class="title">{{ title }}</h2>
      <CommandButton command="params.write" look="primary" icon-position="left" />
    </header>
    <p class="note">{{ t('osd.help') }}</p>
    <p v-if="screens.length === 0" data-testid="osd-off">{{ t('osd.off') }}</p>
    <template v-else>
      <div class="choices">
        <label><span>{{ t('osd.screen') }}</span>
          <Select
            :model-value="String(screen)" :options="screenOptions" data-testid="osd-screen"
            @update:model-value="value => (chosen = Number(value))"
          />
        </label>
        <label><span>{{ t('osd.video') }}</span>
          <Select
            :model-value="video" :options="VIDEOS" data-testid="osd-video" @update:model-value="value => (video = value as Video)"
          />
        </label>
        <label v-if="others.length > 0"><span>{{ t('osd.copyTo') }}</span>
          <Select model-value="" :options="others" data-testid="osd-copy" @update:model-value="to => copy(Number(to))" />
        </label>
        <Button :disabled="drafts.length === 0" data-testid="osd-discard" @click="discard">{{ t('osd.discard') }}</Button>
      </div>
      <Banner v-if="!isOn" tone="warn">{{ t('osd.screenOff', { name: `OSD${screen}_ENABLE` }) }}</Banner>
      <Banner v-if="hidden.length > 0" tone="warn">{{ t('osd.outside', { names: hidden.join(', ') }) }}</Banner>
      <div class="editor">
        <OsdPicture :things="things" :video="video" @move="move" @point="point" />
        <fieldset ref="list" class="items">
          <legend>{{ t('osd.items') }}</legend>
          <div
            v-for="item in items" :key="item.id" class="item" :class="{ pointed: item.id === pointed }"
            :data-osd-row="item.id"
          >
            <Checkbox
              :model-value="shown(item)" :data-osd-show="item.id"
              @update:model-value="on => change(item.en, on ? 1 : 0)"
            >{{ item.id }}</Checkbox>
          </div>
        </fieldset>
      </div>
      <OsdSlots v-if="screen === 5 || screen === 6" :screen="screen" />
    </template>
    <ConfigPage :page="form" :title="t('osd.settings')" />
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Onboard OSD: each screen as a picture its things are dragged about in, and the OSD's other parameters (the
// font among them). What is changed is drafts, written with the others. The thing the pointer is on in the picture is marked in
// the list, and scrolled to.
import { shownValue } from '@flight-deck/param-metadata'
import { Banner, Button, Checkbox, Select } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import ConfigPage from './ConfigPage.vue'
import OsdPicture from './OsdPicture.vue'
import OsdSlots from './OsdSlots.vue'
import type { PageDescriptor } from './descriptor'
import { type OsdItem, type Place, ROWS, type Video, copies, itemsOf, screensOf, settingsOf } from './osd'

defineProps<{
  /** Its title. */
  title: string
}>()

const VIDEOS = Object.keys(ROWS).map(value => ({ value, label: value }))
const { t } = useI18n()
const params = useParams()
/**
 * A parameter's value, as drafted or as the vehicle has it.
 *
 * @param name the parameter
 * @returns the value
 */
function valueOf(name: string): number {
  return shownValue(params.facts(name)) ?? 0
}

/**
 * Whether a thing is shown.
 *
 * @param item the thing
 * @returns true when it is
 */
function shown(item: OsdItem): boolean {
  return valueOf(item.en) !== 0
}

/**
 * Whether a thing has changes that are not written.
 *
 * @param item the thing
 * @returns true when it has
 */
function drafted(item: OsdItem): boolean {
  return [item.en, item.x, item.y].some(name => params.facts(name).draft !== null)
}

const chosen = ref<number | null>(null)
/** The thing the pointer is on in the picture. */
const pointed = ref<string | null>(null)
const list = useTemplateRef<HTMLElement>('list')

/**
 * Marks the thing the pointer is on in the list, and scrolls to it.
 *
 * @param id the thing (null: none)
 */
async function point(id: string | null): Promise<void> {
  pointed.value = id
  await nextTick()
  list.value?.querySelector('.pointed')?.scrollIntoView({ block: 'nearest' })
}
const video = ref<Video>('PAL')
const names = computed(() => [...params.values.value.keys()])
const screens = computed(() => screensOf(names.value))
const screen = computed(() => screens.value.find(n => n === chosen.value) ?? screens.value[0] ?? 1)
const screenOptions = computed(() => screens.value.map(n => ({ value: String(n), label: String(n) })))
const others = computed(() => screenOptions.value.filter(({ value }) => value !== String(screen.value)))
const items = computed(() => itemsOf(screen.value, names.value))
const isOn = computed(() => valueOf(`OSD${screen.value}_ENABLE`) !== 0)
const drafts = computed(() => params.drafted().filter(name => name.startsWith('OSD')))
const things = computed(() => items.value.filter(item => shown(item)).map(item => ({
  id: item.id, x: valueOf(item.x), y: valueOf(item.y),
  draft: drafted(item),
})))
const form = computed<PageDescriptor>(() => ({
  screen: 'ConfigOSD', actions: [],
  items: [...settingsOf(null, names.value), ...settingsOf(screen.value, names.value)]
    .map(id => ({ kind: 'param', id, control: id })),
}))
const hidden = computed(() => things.value.filter(thing => thing.y >= ROWS[video.value]).map(thing => thing.id))

/**
 * Changes a parameter: back to the vehicle's value is no change.
 *
 * @param name the parameter
 * @param value the value
 */
function change(name: string, value: number): void {
  if (params.facts(name).vehicle === value) {
    params.discard(name)
  } else {
    params.draft(name, value)
  }
}

/**
 * Moves a thing.
 *
 * @param id the thing
 * @param to where
 */
function move(id: string, to: Place): void {
  const item = items.value.find(i => i.id === id)

  if (item !== undefined) {
    change(item.x, to.x)
    change(item.y, to.y)
  }
}

/**
 * Copies the things of this screen to another.
 *
 * @param to the other
 */
function copy(to: number): void {
  copies(screen.value, to, names.value).forEach(([from, name]) => change(name, valueOf(from)))
}

/** Takes back what is changed of the OSD and not written. */
function discard(): void {
  for (const name of drafts.value) {
    params.discard(name)
  }
}

</script>

<style lang="postcss" scoped>
.osd-page {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  flex: none;
  padding: var(--space-4) var(--space-6);

  & > * {
    flex: none;
  }
}

.head,
.choices {
  display: flex;
  gap: var(--space-4);
  align-items: center;
}

.head {
  justify-content: space-between;
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.note {
  margin: 0;
  color: var(--color-text-muted);
}

.choices label {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}

.editor {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4);
  align-items: flex-start;
}

.item {
  padding: 0 var(--space-1);
  border-radius: var(--radius-sm);
  outline: 2px solid transparent;

  &.pointed {
    background: var(--color-accent-soft);
    outline-color: var(--color-accent);
  }
}

.items {
  display: grid;
  flex: 1 1 240px;
  grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
  gap: var(--space-1);
  max-height: 480px;
  overflow: auto;
}
</style>
