// The keys of the commands: one listener for the whole window that asks the keymap (`bindingFor`) which binding a key press
// is, in the scopes the app says are active, and runs its command with its arguments through the same path as the palette and
// the buttons (useCommandRunner). Because it is that path, a key never does what the button would not: a dangerous command
// confirms, whichever way it was asked for. A key that types is left to the field the focus is in.
import { type Scope, bindingFor } from '@flight-deck/commands'
import { onBeforeUnmount, onMounted } from 'vue'
import { useCommands } from './host'
import { isTypingTarget } from './keys'
import { useCommandRunner } from './useCommandRunner'

/**
 * Makes every binding in effect run its command, from anywhere in the window, while the component that calls it is mounted.
 * The listener is on the window in the capture phase and prevents the default of a key it knows (Ctrl+P is Chromium's print);
 * a held key (repeat) is ignored, so a command does not run again and again. Call it in a component's `setup` below
 * `provideCommands`.
 *
 * @param scopes the active scopes, the most specific first (the global scope applies always)
 */
export function useCommandKeys(scopes: () => readonly Scope[] = () => []): void {
  const host = useCommands()
  const run = useCommandRunner()
  const onKey = (event: KeyboardEvent): void => {
    const where = { scopes: scopes(), typing: isTypingTarget(event.target), mac: host.mac === true }
    const binding = bindingFor(host.bindings(), event, where)
    if (binding !== null) {
      event.preventDefault()

      if (!event.repeat) {
        void run(binding.id, binding.args)
      }
    }
  }

  onMounted(() => window.addEventListener('keydown', onKey, true))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true))
}
