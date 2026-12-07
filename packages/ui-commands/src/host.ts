// The one thing the kit's command parts (CommandButton, CommandPalette, the keys) need from the application: its registry and
// everything around it, given once with `provideCommands(host)` at the root and read with `useCommands()` below it. The kit
// knows no command, no vehicle and no catalogue: the app gives them here (docs/ELECTRON-UI.md, "Commands").
import { createInjectionState } from '@vueuse/core'
import { type Ref } from 'vue'
import type { Binding, CommandRegistry, PaletteProvider, RecentEntry } from '@flight-deck/commands'

/** The recently used entries, as the palette reads them and the runner adds to them. */
export interface RecentList {
  /** The entries, the one used last first (reactive: read inside a computed, it follows the list). */
  entries(): readonly RecentEntry[]
  /** Notes an entry whose invoke ended `done`: it is first from now on. */
  used(entry: RecentEntry): void
}

/** Whether the palette is shown, and how it is closed. */
export interface PaletteState {
  /** True while the palette is shown. */
  readonly open: Readonly<Ref<boolean>>
  /** Closes it. */
  hide(): void
}

/** What the application gives the kit's command parts. */
export interface CommandHost<C = unknown> {
  /** The commands, and the one way to run them. */
  readonly registry: CommandRegistry<C>
  /** The context the commands run in (read when asked, so a change is followed). */
  context(): C
  /** A message of the interface, with its parameters. */
  say(key: string, params?: Record<string, unknown>): string
  /** The recently used entries. */
  readonly recent: RecentList
  /** The palette's providers (the parameters); none when omitted. */
  providers?(): readonly PaletteProvider[]
  /** The key bindings in effect: the hints the palette and the buttons show, and what the keys run. */
  bindings(): readonly Binding[]
  /** Whether the platform is macOS (`Mod` is Meta there): how chords are read and shown. */
  readonly mac?: boolean
  /** The palette's open state. */
  readonly palette: PaletteState
  /** The address a command's `href` is shown as (the router's, with its base); the route as it is when omitted. */
  hrefOf?(route: string): string
}

const [provideHost, injectHost] = createInjectionState((host: CommandHost) => host)

/**
 * Gives the kit's command parts below this component what they need. Call it in the root's `setup`.
 *
 * @param host the registry, the context and the rest
 */
export function provideCommands<C>(host: CommandHost<C>): void {
  provideHost(host as unknown as CommandHost)
}

/**
 * What `provideCommands` gave, in a component below the one that called it.
 *
 * @returns the host
 */
export function useCommands(): CommandHost {
  const host = injectHost()
  if (host === undefined) {
    throw new Error('useCommands() needs provideCommands(host) in a component above it')
  }

  return host
}
