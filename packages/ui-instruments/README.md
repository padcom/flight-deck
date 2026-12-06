# @flight-deck/ui-instruments

The instruments. For now the HUD: the horizon with its pitch ladder and the speed, altitude and heading boxes, drawn as SVG
(420 x 290) with the design tokens. A value the vehicle has not reported is a dash, the horizon is not drawn without both
angles, a value that has gone quiet is dimmed, hatched and marked "stale" in words, and the whole picture is hatched with "last
heard" when the vehicle is not heard from. Everything is said to a screen reader in words too. Copied once from Drone
Configurator's frontend (`components/fly/hud`, `lib/fly/hud`; MIT, same author) on 2026-12-06; from then on it is Flight Deck's
own. MIT. It knows nothing of a vehicle, MAVLink, the contract or the backend: it draws a model given as data.

`apps/gallery` shows it with a fixed model: `pnpm gallery`.

## Using it

```ts
import '@flight-deck/design/styles.css'
import '@flight-deck/ui-instruments/styles.css'
import { Hud, hudMessages, hudModel } from '@flight-deck/ui-instruments'

createI18n({ legacy: false, locale: 'en', messages: { en: { ...kitMessages, ...hudMessages, ...appMessages } } })
```

```vue
<Hud :model="hudModel(report, reconnecting)" :reconnecting="reconnecting" />
```

The HUD's words are under `hud.` in `src/i18n/locales/en.json`; an app that precompiles its messages adds that folder to its
`@intlify/unplugin-vue-i18n` `include` (as `apps/gallery/vite.config.ts` does). Numbers are formatted by `formatNumber`
(English, fixed decimals, never "-0"), a small stand-in for Drone Configurator's `useFormat`.

## The model

`Hud` takes a `HudModel`: `roll`, `pitch` (degrees), `heading` (0 to 360), `speed` (ground speed, m/s), `altitude` (above home, m),
`climb` (m/s), `battery` (percent), each a `HudValue` (`{ value: number | undefined, stale: boolean }`), plus `mode`, `armed` and
`silent` (the vehicle is not heard from). The HUD draws roll, pitch, heading, speed and altitude; the rest is for the cards.

`hudModel(input, reconnecting)` makes one from a `HudInput`: the groups a vehicle reports with their age in ms (`attitude`,
`speed`, `position`, `battery`), the flat `roll`, `pitch` and `batteryRemaining` for a vehicle without the groups, and
`heartbeatAgeMs`, `mode`, `armed`. The app fills it from the contract. A value older than `STALE_MS` (3 s) is stale; everything is
when the heartbeat is, or while reconnecting.

## Later

docs/ELECTRON-UI.md ("Telemetry: two paths") puts the HUD on the frame path: it reads the latest attitude from a shared buffer in
its own `requestAnimationFrame` loop, with no reactivity, likely on a canvas with the colours of `tokens.ts`. This package is
Drone Configurator's reactive SVG HUD as it was; that change comes with `packages/telemetry`'s frame reader. Gauges, the HSI
and the other instruments come here too.
