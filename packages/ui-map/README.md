# @flight-deck/ui-map

The map engine: Web Mercator ("slippy map") raster tiles drawn on a canvas, pan (drag, arrow keys) and zoom (wheel, + and -,
the buttons), the tile loader (the tiles on screen, nearest first, a few at a time, cancelled when they leave the screen, the
last 200 kept, failures remembered and said once), and what goes over the map: the vehicle (an arrow with its heading, hatched
with "last heard" when its position is old), the path it flew, the path still to fly (a replay), and home. Copied once from
Drone Configurator's frontend (`lib/map`, `components/map`, `composables/useFlightMap.ts`; MIT, same author) on 2026-12-06;
from then on it is Flight Deck's own. MIT. Domain-free: it knows nothing of MAVLink, the vehicle, the contract or the backend.

`apps/gallery` shows it with a vehicle flying a circle: `pnpm gallery`.

## Using it

```ts
import '@flight-deck/design/styles.css'
import '@flight-deck/ui-map/styles.css'
import { FlightMap, MapOverlay, httpTiles, mapMessages } from '@flight-deck/ui-map'

createI18n({ legacy: false, locale: 'en', messages: { en: { ...kitMessages, ...mapMessages, ...appMessages } } })
```

```vue
<FlightMap :tiles="tiles" :source="source">
  <template #default="{ place, size }">
    <MapOverlay :source="source" :place="place" :size="size" />
  </template>
</FlightMap>
```

The map's words are under `map.` in `src/i18n/locales/en.json`; an app that precompiles its messages adds that folder to its
`@intlify/unplugin-vue-i18n` `include` (as `apps/gallery/vite.config.ts` does). The styles use the design tokens only.

## What the app gives it

- **`MapTiles`** (`src/lib/mapTiles.ts`): where the tiles come from. `tile(z, x, y)` gives the bytes and type of a tile or rejects
  with an error that has a `code` (`NOT_FOUND`, `BAD_TYPE`, `TOO_BIG`, `BAD_REQUEST`, `DISABLED`, `OFFLINE_MISS`, `RATE_LIMITED`,
  `UNAVAILABLE`; `ABORTED` for a cancelled one, which is ignored); `cancelTile`; `refresh()`; and the refs `enabled`, `offline`,
  `source`, `info` (the sources and their credits) and `status` (`online`, `offline`, `disabled`, `backing-off`, with a reason).
  A change of the switches, the source or `info` makes the map ask for every tile again.
- **`MapSource`** (`src/lib/mapSource.ts`): what goes over the map, as refs: `vehicle` (a `VehicleMark` or null: `markOf` makes one
  from a position), `trail` (a `Trail` keeps one: thinned, capped at 5000 points, restarted after a jump of a kilometre),
  `ahead` (optional) and `home`.

## Tiles: what is here, and what needs the backend

The defaults are Drone Configurator's: the built-in source is OpenStreetMap's standard layer (`OSM_SOURCE`,
`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, credited "© OpenStreetMap contributors" with a link, always shown on the map),
plus a custom source the user gives a `{z}/{x}/{y}` address for. The settings' keys (`map.enabled`, `map.offline`, `map.source`,
`map.customUrl`, `map.cacheMb`) and the cache sizes are in `src/lib/mapPrefs.ts`.

`httpTiles()` is a stand-in `MapTiles` that asks the tile server from the page with `fetch`. It is there so that a screen can
show a map before the backend serves tiles; it keeps nothing (only the browser's HTTP cache).

TODO, for `packages/tiles` (node) behind the contract, as Drone Configurator's backend does it:
- **The disk cache** (SQLite or files) with its size cap (`map.cacheMb`), clearing it, and what it holds for the settings page.
- **Offline mode** from that cache, and offline prefetch of an area (only for sources whose terms allow it: not OpenStreetMap).
- **The server's limits**: a few requests at a time, backing off after errors (the `backing-off` status), the User-Agent
  (`MAP_USER_AGENT`), OpenStreetMap's tile usage policy.
- **Checking a custom address** (https only, http only to this computer, no credentials, `{z}`, `{x}` and `{y}`) and naming only its
  host. Then the renderer stops asking tile servers itself: the page must not tell a tile server where the vehicle is, and the
  app's CSP need not allow the tile hosts.

## Not here (yet)

The app's glue stays in `apps/ui`: the live and replay map sources (Drone Configurator's `useLiveMapSource`, `useReplayMapSource`),
the map settings model and page, the Plan map and the mock tile service. Missions, fences, rally points, ADS-B and editing tools
come later (docs/MONOREPO.md); the vehicle marker moves to the frame path (docs/ELECTRON-UI.md, "Telemetry: two paths") then.

## What is where

| File | What |
|---|---|
| `src/lib/geo.ts` | The geometry: project and unproject, pan, zoom about a point, the tiles on screen, fit a set of places |
| `src/lib/tileLoader.ts` | The tiles of one map: wanted, in flight, kept, failed |
| `src/lib/mapTiles.ts`, `src/lib/httpTiles.ts` | The tile service the map asks, and the stand-in over `fetch` |
| `src/lib/track.ts` | The vehicle's marker, its trail, `STALE_MS` |
| `src/lib/mapText.ts` | The credit, the one line about missing tiles, the markers' words for a screen reader |
| `src/lib/mapSource.ts`, `src/lib/mapPrefs.ts` | What the app gives the overlays; the settings' keys |
| `src/composables/useFlightMap.ts` | The map without its markup: view, size, tiles on a canvas, pointer and keys |
| `src/components` | `FlightMap` (the map) and `MapOverlay` (vehicle, trail, home), with `map.css` |
