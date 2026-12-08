<template>
  <FieldLine
    :row="row" :label="shownLabel" :values="values"
    @change="value => params.draft(id!, value)" @keep="params.settle(id!, 'keep')" @take="params.settle(id!, 'take')"
  />
</template>

<script setup lang="ts">
// A parameter by its name, with its label at its left, wherever it is on a page.
import type { ParamRow } from '@flight-deck/ui-forms'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import FieldLine from './FieldLine.vue'
import type { ParamItem } from './descriptor'
import { formRows } from './rows'

const props = defineProps<{
  /** The names it may have: the first the vehicle has is it. */
  names: readonly string[]
  /** Its label (none: what ArduPilot calls it). */
  label?: string | undefined
  /** The values of one that is a check box, ticked and not. */
  values?: ParamItem['values'] | undefined
}>()

const { t } = useI18n()
const params = useParams()
const vehicle = useVehicle()
const id = computed(() => props.names.find(name => params.has(name)))

const row = computed(() => (id.value === undefined
  ? undefined
  : formRows({
    screen: '', actions: [], items: [{ kind: 'param', id: id.value, control: id.value }],
  }, {
    facts: name => params.facts(name),
    meta: name => params.meta(name),
    typeOf: name => params.typeOf(name),
    rejection: name => {
      const why = params.rejection(name)

      return why && t(why.key, why.params)
    },
    say: key => t(key),
    disabled: vehicle.link.value.kind !== 'connected',
  })[0] as ParamRow))

const called = computed(() => params.meta(id.value ?? props.names[0]!)?.description)
const shownLabel = computed(() => props.label ?? called.value ?? props.names[0]!)
</script>
