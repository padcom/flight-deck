<template>
  <main class="gallery" :aria-labelledby="`${uid}-title`">
    <h1 :id="`${uid}-title`">{{ t('gallery.title') }}</h1>
    <p class="muted">{{ t('gallery.intro') }}</p>

    <section>
      <h3>{{ t('gallery.section.colours') }}</h3>
      <ul class="swatches">
        <li v-for="token in COLOUR_TOKENS" :key="token" class="swatch" :data-token="token">
          <span class="chip" aria-hidden="true" />
          <code>{{ token }}</code>
        </li>
      </ul>
    </section>

    <section>
      <h3>{{ t('gallery.section.type') }}</h3>
      <ul class="specimens">
        <li v-for="size in TYPE_SIZES" :key="size.token" class="specimen" :data-size="size.token">
          <code>{{ size.token }}</code>
          <span class="sample" :class="{ mono: size.mono, label: size.token === '--font-size-label' }">
            {{ size.token === '--font-size-label' ? t('gallery.sample.labelText') : t('gallery.sample.specimen') }}
          </span>
        </li>
      </ul>
      <p class="hatch-sample">{{ t('gallery.sample.hatch') }}</p>
    </section>

    <section>
      <h3>{{ t('gallery.section.forms') }}</h3>
      <div class="form-demo">
        <EnumField v-model="action" :options="actions" :label="t('gallery.form.action')" />
        <EnumField v-model="orphan" :options="actions" :label="t('gallery.form.unnamed')" />
        <EnumField v-model="action" :options="actions" :label="t('gallery.sample.disabled')" disabled />
      </div>
    </section>

    <section>
      <h3>{{ t('gallery.section.confirm') }}</h3>
      <div class="stack confirm-demo">
        <HoldButton :hold-ms="HOLD_MS">{{ t('gallery.confirm.holdWarn') }}</HoldButton>
        <HoldButton tone="error" :hold-ms="HOLD_MS">{{ t('gallery.confirm.holdError') }}</HoldButton>
        <SecondPress :label="t('gallery.confirm.erase')" :confirm-label="t('gallery.confirm.eraseSure')" />
        <TickUnlock v-model="ticked">{{ t('gallery.confirm.tick') }}</TickUnlock>
        <Button :disabled="!ticked">{{ t('gallery.confirm.spin') }}</Button>
      </div>
    </section>

    <section>
      <h3>{{ t('gallery.section.feedback') }}</h3>
      <div class="row feedback-demo">
        <Menu :label="t('gallery.feedback.menu')" :items="menuItems" />
        <Tooltip v-slot="{ describedby }" :text="t('gallery.feedback.tip')">
          <Button :aria-describedby="describedby">{{ t('gallery.feedback.tipButton') }}</Button>
        </Tooltip>
        <Button @click="pushToast">{{ t('gallery.feedback.push') }}</Button>
        <Popover :label="t('gallery.feedback.popover')" :title="t('gallery.feedback.popoverTitle')">
          <template #trigger>{{ t('gallery.feedback.popover') }}</template>
          <p>{{ t('gallery.feedback.popoverBody') }}</p>
        </Popover>
        <DropPanel :label="t('gallery.feedback.drop')" :title="t('gallery.feedback.dropTitle')" :count="trail ? 1 : 0">
          <Checkbox v-model="trail">{{ t('gallery.feedback.trail') }}</Checkbox>
        </DropPanel>
        <Button @click="dialogOpen = true">{{ t('gallery.dialog.open') }}</Button>
      </div>
      <Dialog v-if="dialogOpen" :title="t('gallery.dialog.title')" @close="dialogOpen = false">
        <p>{{ t('gallery.dialog.body') }}</p>
        <template #actions>
          <Button data-initial-focus @click="dialogOpen = false">{{ t('gallery.dialog.cancel') }}</Button>
          <Button variant="primary" @click="dialogOpen = false">{{ t('gallery.dialog.confirm') }}</Button>
        </template>
      </Dialog>
      <ToastHost :queue="toasts" />
    </section>

    <section>
      <h3>{{ t('gallery.section.surfaces') }}</h3>
      <div class="row">
        <Panel compact aria-labelledby="gallery-panel">
          <SectionLabel id="gallery-panel" :level="4">{{ t('gallery.surface.label') }}</SectionLabel>
          <StatCell :label="t('gallery.surface.stat')">{{ t('gallery.surface.volts') }}</StatCell>
        </Panel>
        <Panel tag="div">
          <StatCell :label="t('gallery.surface.state')" tone="warn">{{ t('gallery.surface.armed') }}</StatCell>
        </Panel>
      </div>
      <div class="stack">
        <Banner tone="info">{{ t('gallery.surface.info') }}</Banner>
        <Banner tone="warn">{{ t('gallery.surface.warn') }}</Banner>
        <Banner tone="error" urgent>{{ t('gallery.surface.alert') }}</Banner>
        <ProgressBar :value="0.6" :label="t('gallery.surface.progress')" />
        <EmptyState :title="t('gallery.surface.emptyTitle')" :help="t('gallery.surface.emptyHelp')">
          <Button variant="primary">{{ t('gallery.sample.primary') }}</Button>
        </EmptyState>
      </div>
    </section>

    <section>
      <h3>{{ t('gallery.section.buttons') }}</h3>
      <div class="row">
        <Button>{{ t('gallery.sample.action') }}</Button>
        <Button variant="primary">{{ t('gallery.sample.primary') }}</Button>
        <Button variant="flight">{{ t('gallery.sample.flight') }}</Button>
        <Button disabled>{{ t('gallery.sample.disabled') }}</Button>
        <Button variant="flight" disabled>{{ t('gallery.sample.disabled') }}</Button>
        <Button variant="primary" disabled>{{ t('gallery.sample.disabled') }}</Button>
        <Button><Icon name="download" /> {{ t('gallery.sample.action') }}</Button>
      </div>
    </section>

    <CommandSample />

    <section>
      <h3>{{ t('gallery.section.fields') }}</h3>
      <div class="row">
        <TextInput v-model="text" :aria-label="t('gallery.sample.text')" :placeholder="t('gallery.sample.text')" />
        <TextInput v-model="value" mono large :aria-label="t('gallery.sample.value')" />
        <TextInput v-model="wrong" invalid :aria-label="t('gallery.sample.invalid')" aria-describedby="gallery-why" />
        <TextInput :model-value="text" disabled :aria-label="t('gallery.sample.disabled')" />
        <Select v-model="option" :aria-label="t('gallery.sample.select')" :options="options" />
        <Select v-model="option" disabled :aria-label="t('gallery.sample.disabled')" :options="options" />
      </div>
      <p id="gallery-why" class="error"><Icon name="warning" /> {{ t('gallery.sample.invalidWhy') }}</p>
    </section>

    <section>
      <h3>{{ t('gallery.section.choices') }}</h3>
      <div class="row">
        <Checkbox v-model="check">{{ t('gallery.sample.check') }}</Checkbox>
        <Checkbox v-model="check" disabled>{{ t('gallery.sample.disabled') }}</Checkbox>
        <Toggle v-model="toggle">{{ t('gallery.sample.toggle') }}</Toggle>
        <Toggle v-model="toggle" disabled>{{ t('gallery.sample.disabled') }}</Toggle>
      </div>
      <div class="row narrow">
        <Toggle id="gallery-toggle-long" v-model="toggle">{{ t('gallery.sample.toggleLong') }}</Toggle>
        <Toggle v-model="toggle" disabled>{{ t('gallery.sample.toggleLong') }}</Toggle>
      </div>
      <div class="row">
        <SegmentedControl v-model="segment" :label="t('gallery.sample.segments')" :options="options" />
        <SegmentedControl v-model="segment" :label="t('gallery.sample.segments')" :options="options" disabled />
      </div>
    </section>

    <section>
      <h3>{{ t('gallery.section.badges') }}</h3>
      <div class="row">
        <Badge>{{ t('gallery.sample.neutral') }}</Badge>
        <Badge tone="info">{{ t('gallery.sample.info') }}</Badge>
        <Badge tone="ok">{{ t('gallery.sample.ok') }}</Badge>
        <Badge tone="warn">{{ t('gallery.sample.warn') }}</Badge>
        <Badge tone="error">{{ t('gallery.sample.error') }}</Badge>
      </div>
    </section>

    <section>
      <h3>{{ t('gallery.section.panels') }}</h3>
      <Tabs v-model="tab" :label="t('gallery.sample.tabs')" :tabs="tabs">
        <template #one>{{ t('gallery.sample.panelOne') }}</template>
        <template #two>{{ t('gallery.sample.panelTwo') }}</template>
      </Tabs>
      <div class="split-demo">
        <SplitPane v-model="size" :label="t('gallery.sample.split')">
          <template #first><p>{{ t('gallery.sample.paneOne') }}</p></template>
          <template #second><p>{{ t('gallery.sample.paneTwo') }}</p></template>
        </SplitPane>
      </div>
      <SectionNav :label="t('gallery.sample.sections')" :sections="sections" />
      <div class="pane-demo">
        <PageSplit>
          <Pane>
            <template #top><SectionLabel :level="4">{{ t('gallery.pane.top') }}</SectionLabel></template>
            <p v-for="n in 12" :key="n">{{ t('gallery.pane.line', { n }) }}</p>
            <template #bottom><Button variant="primary">{{ t('gallery.pane.bottom') }}</Button></template>
          </Pane>
          <Pane tag="aside"><p>{{ t('gallery.pane.aside') }}</p></Pane>
        </PageSplit>
      </div>
    </section>

    <section>
      <h3>{{ t('gallery.section.table') }}</h3>
      <div class="table-demo">
        <!-- 2000 rows of which only those in view are in the page; the name and the value are edited, a click sorts. -->
        <DataTable
          v-model:sort="tableSort"
          :rows="tableRows"
          :columns="tableColumns"
          :row-key="tableRowKey"
          :label="t('gallery.table.label')"
          @edit="tableEdited"
        />
      </div>
    </section>

    <section>
      <h3>{{ t('gallery.section.icons') }}</h3>
      <ul class="icons">
        <li v-for="name in ICON_NAMES" :key="name"><Icon :name="name" /> <code>{{ name }}</code></li>
      </ul>
    </section>

    <section>
      <h3>{{ t('gallery.section.contextMenu') }}</h3>
      <ContextMenu :label="t('gallery.context.label')" :items="contextItems" @select="contextChosen = $event">
        <div class="context-area" tabindex="0">{{ t('gallery.context.area') }}</div>
      </ContextMenu>
      <p class="muted" aria-live="polite">
        {{ contextChosen === null ? t('gallery.context.none') : t('gallery.context.chosen', { item: contextLabel }) }}
      </p>
    </section>

    <HudSample />

    <MapSample />

    <FormsSample />

    <ParamTableSample />
  </main>
</template>

<script setup lang="ts">
// Every component of the kit in its states (Drone Configurator's Gallery screen, on its own): what a developer looks at to see
// that a change to a token or a component holds. It uses nothing but @flight-deck/design.
import {
  Badge,
  Banner,
  Button,
  Checkbox,
  type Column,
  ContextMenu,
  DataTable,
  Dialog,
  DropPanel,
  EmptyState,
  EnumField,
  HOLD_MS,
  HoldButton,
  ICONS,
  Icon,
  type IconName,
  Menu,
  PageSplit,
  Pane,
  Panel,
  Popover,
  ProgressBar,
  SecondPress,
  SectionLabel,
  SectionNav,
  SegmentedControl,
  Select,
  type Sort,
  SplitPane,
  StatCell,
  Tabs,
  TextInput,
  TickUnlock,
  ToastHost,
  Toggle,
  Tooltip,
  createToasts,
} from '@flight-deck/design'
import { computed, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import CommandSample from './samples/CommandSample.vue'
import FormsSample from './samples/FormsSample.vue'
import HudSample from './samples/HudSample.vue'
import MapSample from './samples/MapSample.vue'
import ParamTableSample from './samples/ParamTableSample.vue'

const { t } = useI18n()
const uid = useId()

const COLOUR_TOKENS = [
  '--color-bg',
  '--color-surface',
  '--color-surface-raised',
  '--color-text',
  '--color-text-muted',
  '--color-border',
  '--color-border-strong',
  '--color-accent',
  '--color-accent-soft',
  '--color-on-accent',
  '--color-ok',
  '--color-ok-soft',
  '--color-warn',
  '--color-warn-soft',
  '--color-error',
  '--color-error-soft',
  '--color-route',
  '--color-text-dim',
  '--color-on-warn',
  '--color-on-error',
  '--color-warn-progress',
  '--color-error-progress',
  '--color-accent-hover',
  '--color-map',
]

/** The type scale, from the smallest: a token each, and whether the size is for a value (in the mono face). */
const TYPE_SIZES = [
  { token: '--font-size-label', mono: false },
  { token: '--font-size-sm', mono: false },
  { token: '--font-size-md', mono: false },
  { token: '--font-size-value-sm', mono: true },
  { token: '--font-size-value', mono: true },
  { token: '--font-size-lg', mono: false },
  { token: '--font-size-card', mono: true },
  { token: '--font-size-title', mono: false },
  { token: '--font-size-xl', mono: false },
  { token: '--font-size-2xl', mono: false },
  { token: '--font-size-hero', mono: true },
]
const ICON_NAMES = Object.keys(ICONS) as IconName[]

/** The sample rows of the table: 2000 of them, of which the table draws the few in view. */
interface SampleRow {
  id: number
  name: string
  value: number
}
const tableRows = ref<SampleRow[]>(Array.from({ length: 2000 }, (_unused, n) => ({
  id: n + 1,
  name: `ITEM_${String(n + 1).padStart(4, '0')}`,
  value: (n * 37) % 1000,
})))
const tableSort = ref<Sort | null>(null)
const tableColumns = computed<Column<SampleRow>[]>(() => [
  { id: 'id', header: t('gallery.table.col.number'), value: row => row.id, sortable: true, align: 'end', width: 100 },
  { id: 'name', header: t('gallery.table.col.name'), value: row => row.name, sortable: true, editable: true, width: 220 },
  { id: 'value', header: t('gallery.table.col.value'), value: row => row.value, sortable: true, editable: true, align: 'end' },
])
const tableRowKey = (row: SampleRow): number => row.id

/**
 * A cell of the sample table was edited: the row is replaced by a changed copy, as a store would.
 *
 * @param row the row
 * @param column the column
 * @param text what was typed
 */
function tableEdited(row: SampleRow, column: Column<SampleRow>, text: string): void {
  const edited = column.id === 'value' ? { ...row, value: Number(text) || 0 } : { ...row, name: text }

  tableRows.value = tableRows.value.map(candidate => (candidate.id === row.id ? edited : candidate))
}

const options = computed(() => [
  { value: 'one', label: t('gallery.sample.optionOne') },
  { value: 'two', label: t('gallery.sample.optionTwo') },
])
const tabs = computed(() => [
  { id: 'one', label: t('gallery.sample.tabOne') },
  { id: 'two', label: t('gallery.sample.tabTwo') },
])
const sections = computed(() => [
  { id: 'first', to: '/', label: t('gallery.sample.sectionOne') },
  { id: 'second', to: '/second', label: t('gallery.sample.sectionTwo') },
])

const text = ref('')
const wrong = ref('abc')
const value = ref('1500')
/** The gallery's own toast queue, with the three severities already in it (they stay: sticky). */
const toasts = createToasts()
for (const [severity, key] of [['success', 'ok'], ['warning', 'warn'], ['error', 'bad']] as const) {
  toasts.push({ severity, text: t(`gallery.feedback.toast.${key}`), sticky: true })
}
const menuItems = computed(() => [
  { id: 'fly', label: t('gallery.feedback.item.fly') },
  { id: 'home', label: t('gallery.feedback.item.home'), disabled: true },
  { id: 'look', label: t('gallery.feedback.item.look') },
  { id: 'copy', label: t('gallery.feedback.item.copy'), hint: 'Ctrl C' },
])

/** Pushes one more toast, so that the queue can be seen to fill and to wait. */
function pushToast(): void {
  toasts.push({ severity: 'success', text: t('gallery.feedback.toast.more', { n: Date.now() % 1000 }) })
}

const ticked = ref(false)
const dialogOpen = ref(false)
/** The enum fields: a value with a name, and one that has none in the list (the field shows it as it is). */
const action = ref(1)
const orphan = ref(7)
const actions = computed(() => [0, 1, 2].map(n => ({ value: n, label: t(`gallery.form.action${n}`) })))
const option = ref('one')
const segment = ref('one')
const check = ref(true)
// The DropPanel's demo: one setting under the button, its badge on while it is on.
const trail = ref(false)
const toggle = ref(true)
const tab = ref('one')
const size = ref(50)

/** The sample context menu: its items, and which was chosen last (its id). */
const contextChosen = ref<string | null>(null)
const contextItems = computed(() => ['fly', 'copy', 'delete'].map(id => ({
  id,
  label: t(`gallery.context.item.${id}`),
  danger: id === 'delete',
})))
const contextLabel = computed(() => contextItems.value.find(item => item.id === contextChosen.value)?.label ?? '')
</script>
