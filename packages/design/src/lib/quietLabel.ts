// The labels of a field with a list. A browser takes a press on a label, as wide as it may be, for one on its field: the list
// would open again when a press beside it is to close it. Only the field itself opens it.
import { type Ref, computed } from 'vue'
import { useEventListener } from '@vueuse/core'

/**
 * Has presses on the labels of a field leave the field alone.
 *
 * @param input the field
 */
export function useQuietLabels(input: Ref<HTMLInputElement | null>): void {
  const labels = computed(() => [...input.value?.labels ?? []])
  useEventListener(labels, 'click', event => {
    if (!input.value?.parentElement?.contains(event.target as Node)) {
      event.preventDefault()
    }
  })
}
