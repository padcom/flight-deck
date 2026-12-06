# @flight-deck/design

Flight Deck's look and feel: the tokens, the fonts, the icons, the generic styles and the kit's Vue components. Copied once
from Drone Configurator's frontend (MIT, same author) on 2026-12-06; from then on it is Flight Deck's own and the two develop
independently. Domain-free: nothing here knows about vehicles, MAVLink, parameters or the backend. It depends on Vue and
vue-i18n only.

`apps/gallery` shows every component in its states: `pnpm gallery`.

## Using it

```ts
import '@flight-deck/design/styles.css' // fonts, tokens, base, the kit's styles: once, before the screens' own styles
import { Button, HoldButton, kitMessages } from '@flight-deck/design'

createI18n({ legacy: false, locale: 'en', messages: { en: { ...kitMessages, ...appMessages } } })
```

The kit's own words are under `kit.` in `src/i18n/locales/en.json`. An app that precompiles its messages (the strict CSP) adds
that folder to its `@intlify/unplugin-vue-i18n` `include`, as `apps/gallery/vite.config.ts` does.

Canvas code (HUD, map layers, charts) takes its colours and sizes from `COLOR`, `HUD`, `SPACE`, `FONT`, `FONT_SIZE`, `RADIUS`
and `CONTROL_HEIGHT` (`src/tokens/tokens.ts`), which a test keeps equal to `tokens.css`.

## What is where

| Folder | What |
|---|---|
| `src/tokens` | `tokens.css` (the values), `tokens.ts` (the same for canvas code), the WCAG contrast test |
| `src/fonts` | IBM Plex Sans and Mono from `@fontsource`, bundled (`THIRD-PARTY-NOTICES.md` at the root) |
| `src/icons` | The icon set and `Icon` |
| `src/styles` | Generic CSS only: base, kit, surfaces, panels, forms, feedback, dialog, data table, pane, section nav |
| `src/components/controls` | Button, Checkbox, Toggle, Select, TextInput, SegmentedControl, Tabs, EnumField |
| `src/components/surfaces` | Panel, Pane, PageSplit, SplitPane, DropPanel, SectionNav, SectionLabel, StatCell, Badge, Banner, EmptyState, ProgressBar |
| `src/components/overlays` | Dialog, Popover, Menu, ContextMenu, Tooltip, ToastHost (and `src/composables/toasts.ts`) |
| `src/components/data` | DataTable (windowed rows, sort, resize, filter, keys) |
| `src/components/safety` | HoldButton, SecondPress, TickUnlock (timings in `src/lib/safety.ts`) |
| `src/lib` | The DOM-free logic the components are made of: keys, menu keys, context menu placement, table, row window, enum field |

Screen styles (Plan, Parameters, Setup, Fly, Logs) are not here: they belong to the screens, written with the tokens. A
missing control is added to the kit, not to a screen.

## Design rules

Values live in one place: `src/tokens/tokens.css` (and its mirror `tokens.ts`). Use the tokens, and change a value there or
nowhere.

**One theme:** dark. No light theme, no high-contrast theme, no `[data-theme]` switch.

**Colour**

- `--color-accent` (cyan) is the one accent: the primary action on a screen, the selected item, focus, live data.
- `--color-route` (magenta) is only for the planned path on a map.
- `--color-ok`, `--color-warn` and `--color-error` are only for status, and always come with an icon or text. Colour is
  never the only sign. `-soft` variants are the background behind text of that colour.
- `--color-border` divides. `--color-border-strong` is the edge of a control.
- Every pair of text and background meets WCAG AA (`tokens.test.ts`, `controlColours.test.ts`); no stylesheet writes a colour
  out (`kit.test.ts`).

**Type:** IBM Plex Sans, with IBM Plex Mono for values, units and names of things the vehicle holds. Both are bundled.

| Use | Size and weight |
|---|---|
| Page title | `--font-size-xl`, 600 |
| Panel title | `--font-size-lg`, 600 |
| Section label | 11 to 12 px, 600, capitals, wide letter-spacing, muted |
| Body and controls | `--font-size-md` |
| Secondary text | `--font-size-sm`, muted |

**Space and shape:** a 4 px step (`--space-*`). Panels pad 20 px, main content 28 to 32 px. Radii are `--radius-sm` for
small things, `--radius-md` for controls and `--radius-lg` for panels.

**Controls:** every control and pressable row is `--control-height` (44 px), tables included. There is no compact row and no
density option.

**Panes and scrolling:** from 1000 px wide the page never scrolls. The frame fills the window, and each pane scrolls on its own.
Toolbars and tab bars above a list stay put. Maps and video fill their pane, down to 240 px. Where a table needs more rows,
its pane is made bigger: panes are resizable (`SplitPane`), with minimum sizes, a keyboard way to resize, and the split
remembered per user. Below 1000 px the panes stack and the page scrolls.

**Numbers with names:** where a value has a name, show the name. `EnumField` picks from a list or takes a number, and a
number with no name is shown as the number.

**What the vehicle's state stops** (armed, not known to be disarmed, no vehicle): no warning banner in the page, and no room
kept for one. The control stays where it is and can be pressed; pressing it is refused with an error toast that says why and
what to do. A state that only changes what an action means is a warning toast when it begins. What the app itself is doing
(a download under way) may still turn a control off.

**Confirming dangerous actions:** say what will happen and on which vehicle.

| Action | Confirmation |
|---|---|
| Arming, and anything as dangerous | Hold (`HoldButton`) |
| Destructive or group commands | Second press on the same button, showing exactly what it applies to (`SecondPress`) |
| Bench tests such as spinning motors | A tick box unlocks them (`TickUnlock`) |
| Anything else | None, to keep workflows short |

Enter alone must never confirm. After a write to the vehicle, read it back and show the result.

**Copy:** English only, for pilots and builders in the field. Plain, short sentences that say what happens: "Return home",
"Nothing is sent until you confirm." Name the vehicle. Errors say what to do next. Every string goes through vue-i18n (one `en`
catalog), and every action works from the keyboard.

## Never

- A light theme, a high-contrast theme or a density option. There is one dark theme and one control height.
- Page-level scrolling at desktop widths.
- Typed confirmations ("type DELETE to continue").
- Spinning motors with propellers on. Bench tests are always propellers off.
- A second accent colour, or a status colour used for decoration.
- Anything from a domain in this package: vehicles, MAVLink, parameters, the contract. It takes data, not sources.
