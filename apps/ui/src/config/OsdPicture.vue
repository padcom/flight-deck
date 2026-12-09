<template>
  <div ref="picture" class="picture" :style="{ '--columns': COLUMNS, '--rows': ROWS[video] }" :data-video="video">
    <button
      v-for="thing in things"
      :key="thing.id"
      type="button"
      class="thing"
      :class="{ draft: thing.draft }"
      :style="{ '--x': thing.x, '--y': thing.y }"
      :data-osd-item="thing.id"
      :aria-label="t('osd.place', { name: thing.id, x: thing.x, y: thing.y })"
      @pointerenter="emit('point', thing.id)"
      @pointerleave="emit('point', null)"
      @focus="emit('point', thing.id)"
      @blur="emit('point', null)"
      @pointerdown="event => grab(event, thing)"
      @pointermove="drag"
      @pointerup="drop"
      @pointercancel="drop"
      @keydown="event => step(event, thing)"
    >{{ lookOf(thing.id) }}</button>
  </div>
</template>

<script setup lang="ts">
// The picture of an OSD screen: each thing where it will be, dragged with the pointer or moved with the arrow keys. It says which
// thing the pointer is on, or the keyboard.
import { shallowRef, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { COLUMNS, type Place, ROWS, type Video, inside, lookOf, moved } from './osd'

/** A thing in the picture. */
export interface Thing extends Place {
  /** Its name. */
  id: string
  /** Whether its place is not written yet. */
  draft: boolean
}

const props = defineProps<{
  /** The things shown. */
  things: readonly Thing[]
  /** The video's system. */
  video: Video
}>()

const emit = defineEmits<{
  /** A thing is moved. */
  move: [id: string, to: Place]
  /** The pointer, or the focus, is on a thing (null: on none). */
  point: [id: string | null]
}>()

const { t } = useI18n()
const picture = useTemplateRef<HTMLElement>('picture')
/** The thing held, and where in the picture the pointer took it (in cells, from its place). */
const held = shallowRef<{ id: string, from: Place } | null>(null)

/**
 * Puts a thing somewhere, when it is elsewhere now.
 *
 * @param id the thing
 * @param to where
 */
function place(id: string, to: Place): void {
  if (!props.things.some(thing => thing.id === id && thing.x === to.x && thing.y === to.y)) {
    emit('move', id, to)
  }
}

/**
 * Where the pointer is, in cells.
 *
 * @param event the pointer
 * @returns the place
 */
function cellOf(event: PointerEvent): Place {
  const box = picture.value!.getBoundingClientRect()

  return { x: (event.clientX - box.left) / box.width * COLUMNS, y: (event.clientY - box.top) / box.height * ROWS[props.video] }
}

/**
 * Takes hold of a thing.
 *
 * @param event the pointer
 * @param thing the thing
 */
function grab(event: PointerEvent, thing: Thing): void {
  const at = cellOf(event)
  held.value = { id: thing.id, from: { x: at.x - thing.x, y: at.y - thing.y } }
  const button = event.currentTarget as HTMLElement
  button.setPointerCapture(event.pointerId)
}

/**
 * Moves the thing held.
 *
 * @param event the pointer
 */
function drag(event: PointerEvent): void {
  if (held.value !== null) {
    const { id, from } = held.value
    const at = cellOf(event)
    place(id, inside({ x: at.x - from.x, y: at.y - from.y }, props.video))
  }
}

/** Lets the thing go. */
function drop(): void {
  held.value = null
}

/**
 * Moves a thing by a key.
 *
 * @param event the key
 * @param thing the thing
 */
function step(event: KeyboardEvent, thing: Thing): void {
  const to = moved(event.key, thing, props.video)

  if (to !== null) {
    event.preventDefault()
    place(thing.id, to)
  }
}

</script>

<style lang="postcss" scoped>
.picture {
  --cell-w: 20px;
  --cell-h: 30px;

  position: relative;
  flex: none;
  width: calc(var(--columns) * var(--cell-w));
  height: calc(var(--rows) * var(--cell-h));
  overflow: hidden;
  background-color: #35505c;
  background-image:
    linear-gradient(rgb(255 255 255 / 8%) 1px, transparent 1px),
    linear-gradient(90deg, rgb(255 255 255 / 8%) 1px, transparent 1px);
  background-size: var(--cell-w) var(--cell-h);
}

.thing {
  position: absolute;
  top: calc(var(--y) * var(--cell-h));
  left: calc(var(--x) * var(--cell-w));
  height: var(--cell-h);
  padding: 0;
  font-family: var(--font-mono);
  font-size: 20px;
  letter-spacing: calc(var(--cell-w) - 1ch);
  line-height: var(--cell-h);
  color: #fff;
  text-shadow: 0 0 3px #000, 0 0 3px #000;
  white-space: pre;
  cursor: grab;
  background: none;
  border: 0;
  touch-action: none;

  &.draft {
    color: #ffd866;
  }

  &:focus-visible {
    outline: 2px solid #7bd8f0;
  }
}
</style>
