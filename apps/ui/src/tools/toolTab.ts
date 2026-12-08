// The tool that is shown on the Tools screen: another screen may open one.
import { createGlobalState } from '@vueuse/core'
import { ref } from 'vue'

/** Its tab. */
export const useToolTab = createGlobalState(() => ref('inspector'))
