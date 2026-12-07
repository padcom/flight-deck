<template>
  <ToolPage :title="t('tools.tab.outputs')" screen="Outputs">
    <p class="note">{{ t('outputs.help') }}</p>
    <label class="field">
      <span>{{ t('outputs.what') }}</span>
      <Select :model-value="form.what" :options="whats" data-testid="output-what"
        @update:model-value="what => edit({ what } as Edit)" />
    </label>
    <label class="field">
      <span>{{ t('outputs.how') }}</span>
      <Select :model-value="form.kind" :options="kinds" data-testid="output-kind"
        @update:model-value="kind => edit({ kind } as Edit)" />
    </label>
    <PortFields v-if="form.kind === 'serial'" :port="form.serial" @update:port="serial => edit({ serial })" />
    <template v-else>
      <label v-if="form.kind === 'udpout' || form.kind === 'tcp'" class="field">
        <span>{{ t('outputs.host') }}</span>
        <TextInput :model-value="form.host" @update:model-value="host => edit({ host })" />
      </label>
      <label class="field">
        <span>{{ t('cmd.link.port') }}</span>
        <NumberInput :model-value="form.port" data-testid="output-port" @update:model-value="port => edit({ port: port ?? 0 })" />
      </label>
    </template>
    <Checkbox v-if="form.what === 'mavlink'" :model-value="form.control" @update:model-value="control => edit({ control })">
      {{ t('outputs.control') }}
    </Checkbox>
    <template v-if="form.what === 'cot'">
      <label class="field">
        <span>{{ t('outputs.callsign') }}</span>
        <TextInput :model-value="form.cot.callsign" data-testid="cot-callsign"
          @update:model-value="callsign => edit({ cot: { ...form.cot, callsign } })" />
      </label>
      <label class="field">
        <span>{{ t('outputs.cotType') }}</span>
        <TextInput :model-value="form.cot.type" list="cot-types" data-testid="cot-type"
          @update:model-value="type => edit({ cot: { ...form.cot, type } })" />
        <datalist id="cot-types">
          <option v-for="type in COT_TYPES" :key="type" :value="type">{{ t(`outputs.cotTypes.${type}`) }}</option>
        </datalist>
      </label>
      <label class="field">
        <span>{{ t('outputs.seconds') }}</span>
        <NumberInput :model-value="form.cot.seconds"
          @update:model-value="seconds => edit({ cot: { ...form.cot, seconds: seconds ?? 1 } })" />
      </label>
    </template>
    <template v-if="form.what === 'nmea'">
      <fieldset class="sentences">
        <legend>{{ t('outputs.sentences') }}</legend>
        <Checkbox
          v-for="name in NMEA_SENTENCES" :key="name" :model-value="form.nmea.sentences.includes(name)" :data-sentence="name"
          @update:model-value="on => choose(name, on)"
        >{{ t(`outputs.sentence.${name}`) }}</Checkbox>
      </fieldset>
      <label class="field">
        <span>{{ t('outputs.hz') }}</span>
        <NumberInput :model-value="form.nmea.hz" @update:model-value="hz => edit({ nmea: { ...form.nmea, hz: hz ?? 5 } })" />
      </label>
    </template>
    <Checkbox :model-value="form.atStart" data-testid="output-at-start" @update:model-value="atStart => edit({ atStart })">
      {{ t('outputs.atStart') }}
    </Checkbox>
    <div class="actions">
      <CommandButton command="output.start" look="primary" icon-position="none" />
      <CommandButton command="output.support.ask" icon-position="none" />
    </div>
    <ul class="list" data-testid="outputs">
      <li v-for="one in link.outputs.value" :key="one.id">
        <span>{{ t(`outputs.whats.${one.what}`) }}</span>
        <span>{{ targetText(one.target) }}</span>
        <span :data-sent="one.sent">
          {{ one.error === null ? t('outputs.sent', { size: (one.sent / 1000).toFixed(1) }) : one.error }}
        </span>
        <CommandButton command="output.stop" :args="{ id: one.id }" icon-position="none" />
      </li>
    </ul>
  </ToolPage>
</template>

<script setup lang="ts">
// What is sent on: the link itself to another ground station, or where the vehicle is.
import { NMEA_SENTENCES, type NmeaSentence } from '@flight-deck/contract'
import { Checkbox, NumberInput, Select, TextInput } from '@flight-deck/design'
import { CommandButton } from '@flight-deck/ui-commands'
import { useI18n } from 'vue-i18n'
import type { OutputForm } from '../backend/linkTools'
import { useTools } from '../backend/tools'
import PortFields from '../config/PortFields.vue'
import ToolPage from '../config/ToolPage.vue'
import { targetText } from '../flight/model'

/** A change of the form. */
type Edit = Partial<OutputForm>

const { t } = useI18n()
const { link } = useTools()
const { form } = link
const COT_TYPES = ['a-f-A-M-H-Q', 'a-f-A-M-F-Q', 'a-f-A-C-H', 'a-f-A-C-F', 'a-f-G-E-V', 'a-f-S']
const whats = ['mavlink', 'nmea', 'cot'].map(value => ({ value, label: t(`outputs.whats.${value}`) }))
const kinds = ['udpout', 'udp', 'tcp', 'tcpserver', 'serial'].map(value => ({ value, label: t(`outputs.hows.${value}`) }))

/**
 * Changes the form.
 *
 * @param change what changes
 */
function edit(change: Edit): void {
  form.value = { ...form.value, ...change }
}

/**
 * Chooses a sentence, or not.
 *
 * @param name the sentence
 * @param on whether it is said
 */
function choose(name: NmeaSentence, on: boolean): void {
  const sentences = NMEA_SENTENCES.filter(one => (one === name ? on : form.value.nmea.sentences.includes(one)))
  edit({ nmea: { ...form.value.nmea, sentences } })
}
</script>

<style lang="postcss" scoped>
.sentences {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
}

.list {
  padding: 0;
  list-style: none;
}

.list li {
  display: flex;
  gap: var(--space-4);
  align-items: center;
  justify-content: space-between;
  padding: var(--space-1) 0;
  border-bottom: 1px solid var(--color-border);
}
</style>
