# Electron: the UI layer

Date: 2026-12-06. A follow-up to the Electron section of `ESTIMATE.md`: how the UI would be built, and with which
framework.

## What the UI has to cope with

| Demand | From MP | What it rules out |
|---|---|---|
| Telemetry at 10–50 Hz per vehicle, several vehicles, hundreds of fields | `CurrentState` (~600 fields) bound to the HUD, Quick View, status table and gauges | Pushing every value through framework reactivity at the incoming rate |
| A HUD, a map with long trails and many markers, live graphs | `HUD.cs` (3.9 k lines), GMap.NET (used in 209 files), ZedGraph | Drawing them with DOM elements |
| Dense forms: 65 setup/config panels, ~420 parameter-bound fields in the tuning pages alone | `GCSViews/ConfigurationView` | Hand-writing each form |
| Big tables: 1,000+ parameters, 700-item missions with per-command columns | Full Parameter List, the Flight Planner grid | Non-virtualised tables |
| Docking, a second monitor | MP users undock the HUD or map today with workarounds | A single fixed layout |
| English only (decided 2026-12-06: no translations, no RTL) | MP ships 1,260 `.resx` files; only the neutral English ones are read | Nothing: strings go through one `en` vue-i18n catalog, as in Drone Configurator |
| Safety: arming, motor tests, writes to an armed vehicle | | Fire-and-forget commands |

## The framework: Vue 3

**Recommendation: Vue 3 + TypeScript + Vite, starting from Drone Configurator's frontend.**

1. **Reuse decides it.** Drone Configurator's frontend is Vue 3.5 with vue-router and vue-i18n and almost nothing else
   (checked: no component library, no store library). It has ~65 k lines of source: a tested UI kit (DataTable with
   windowing, Dialog, ContextMenu, HoldButton/SecondPress safety confirmations, SplitPane, SectionNav, …), the raster
   map engine and tile cache, the HUD, connect, parameters, and part of plan/setup/tune/logs. It also has Playwright
   end-to-end tests and CI performance budgets. In any other framework that's 20–30 pw to redo.
2. **Vue's reactivity fits telemetry.** Dependencies are tracked per component, so a changed altitude re-renders only
   what reads it. `shallowRef` and `markRaw` keep large objects (missions, parameter tables, map state) out of deep
   tracking.
3. **It's the team's own stack:** the padcom Vue templates and ESLint config, and Drone Configurator's conventions.
4. **The heavy parts don't depend on the framework anyway.** HUD, map and graphs are imperative canvas/WebGL, wrapped
   in thin components. Solid's or Svelte's faster reactivity would only speed up the parts that are already cheap.

**When another framework would be right:**
- **React:** a large team hired from the market, or a hard need for React-only libraries (AG Grid's full feature set,
  deck.gl, react-map-gl). It costs the Drone Configurator reuse.
- **Svelte/Solid:** only on a fresh start, and only for smaller bundles or less runtime. Neither matters in Electron.
- **Angular:** strong forms and structure, but heavy, and Mission Planner's forms will be generated from metadata
  anyway (below).

**Libraries to add to Drone Configurator's set, only where the kit has gaps:**

| Need | Library | Why |
|---|---|---|
| Accessible primitives (combobox, menus, tooltips, focus trapping) | Reka UI (headless) | Keyboard and screen-reader behaviour without a visual style; wrap them in the kit's own look |
| Docking | dockview (has Vue bindings) | Tabs, splits, floating groups, saved layouts |
| Vector map (optional) | MapLibre GL | Only if vector tiles, 3D terrain or very large overlays are needed. Drone Configurator's raster engine is enough for MP's 2D map |
| Graphs | uPlot | Millions of points for logs; fast live graphs |
| 3D view | three.js | Replaces OpenTK's 3D view |
| Utilities | VueUse | Composables for timers, events, storage |

Skip full component kits (Vuetify, Quasar, PrimeVue): they come with a look and density that would fight Drone
Configurator's design rules.

## The architecture

### Processes

```
main process          windows, menus, native dialogs, updater; no app logic
  │
  ├─ backend (utilityProcess)   vehicle sessions, MAVLink, logs, tiles, files, SITL
  │      │  MessagePort per renderer (a direct channel, main isn't in the path)
  ├─ renderer: main window      the screens
  └─ renderer: undocked window  HUD or map on a second monitor, same backend, same ports
```

- Renderers run with `contextIsolation`, `sandbox` and no Node integration, under a strict CSP. Only the backend touches
  the network, files and devices. Map tiles come from the backend's tile service, as in Drone Configurator.
- **One typed contract** between backend and UI: requests and responses, events and subscriptions, as TypeScript types
  plus runtime validators. The contract file is the single source for both sides. Drone Configurator already has a
  contract and generated types (`src/generated`); keep that idea and change the transport from CBOR over the CEF bridge
  to `MessagePort`.

### Telemetry: two paths

1. **The reactive path:** for numbers people read (Quick View, status, cards). The backend coalesces each vehicle's
   state to **at most 10–15 updates a second**, sends only what changed, and the renderer applies the deltas to a
   `shallowRef` store per vehicle. Readable values don't need to change faster than eyes do.
2. **The frame path:** for things that move (HUD, map vehicle, live graphs). The backend writes the latest attitude,
   position and rates into a small shared buffer (`SharedArrayBuffer`, or the latest message on a dedicated port), and
   each drawing component reads it in its own `requestAnimationFrame` loop. **No reactivity is involved.** The HUD gets
   the latest value every frame and never queues up stale ones.

That split is what keeps a 4-vehicle swarm at 50 Hz cheap. Measure it in a CI budget (frame time, update cost per
vehicle), as Drone Configurator does for its screens.

### State

- **The backend owns the truth:** connections, vehicles, parameters, missions, downloads. The renderer holds
  projections plus pure UI state (selection, filters, layout).
- One composable per concern (`useVehicle(id)`, `useParams(id)`, `useMission(id)`), as Drone Configurator does. Add
  Pinia only if devtools inspection of the stores becomes worth it.
- **Every write is a command with a read-back.** The UI shows pending → confirmed / changed by the vehicle / failed. It's
  never optimistic for anything the vehicle owns. Drone Configurator's verified parameter writes are the model.

### Screens: MP's organisation, web-native layout

As in the NetBeans plan: keep MP's **information architecture**, not its pixels.

| MP | Vue/Electron |
|---|---|
| Data, Plan, Setup, Config, Simulation, Help | Top-level routes, the same order and names |
| Flight Data's HUD, tabs and map | A dockview layout with three panels, MP's arrangement as the default, saved per user; any panel can float into its own window (a new `BrowserWindow`, same backend ports) |
| Flight Planner's map, waypoint grid and side panel | Map panel, virtualised grid panel (the kit's `DataTable`, one column set per `MAV_CMD`), side panel |
| Setup/Config navigation | Drone Configurator's `SectionNav` with search, MP's page tree as its content |
| Messages | A panel with filter and copy. Safety alerts stay on the HUD |
| Calibrations, initial setup, firmware | Step-by-step flows with the kit's safety confirmations |
| Planner settings, key bindings | A Settings route; Drone Configurator's rebindable keymap and command palette |

### Forms from data, not by hand

- **A screen spec from MP.** The same structure extractor as in the Java plan reads each Designer file and `.resx` and
  writes a spec: groups, fields, labels, parameter names, ranges, handlers. A generator turns the spec into a Vue SFC
  skeleton and i18n keys. The code-behind's logic moves to the backend (TypeScript), or to a composable when it's purely
  about the UI.
- **Parameter pages as descriptors.** The ~20 mainly-parameter panels become descriptors (sections, parameters,
  overrides) rendered by one `ParamForm` component. It gets ranges, units, enumerations and bitmasks from ArduPilot's
  metadata, which Drone Configurator already downloads and caches.
- **Text:** English only (decided 2026-12-06). The spec's English labels become keys in one `en` catalog. No other
  languages and no RTL.

### Testing

- **Vitest** for composables, the kit and the generated forms.
- **Playwright with Electron** for end-to-end tests: against the simulated autopilot on every PR, and against SITL on
  Linux, macOS and Windows.
- Per screen, the **organisation checklist** generated from its spec (every group, field and action present, in order).
- **Performance budgets** in CI: cold start, screen switch, parameter filter keystroke, 1,000-row table scroll,
  700-item mission, HUD frame time with 4 vehicles at 50 Hz.

## Decisions to make with Drone Configurator's rules

Drone Configurator has rules that suit a configurator. Some don't suit a full ground station:

1. **One dark theme only.** Decided 2026-12-06: kept. Mission Planner has exactly Drone Configurator's theme, with no
   high-contrast or light theme.
2. **One control height, no density option.** Decided 2026-12-06: kept, tables included (44 px rows). The Plan screen's
   map/grid split and the other table panes are resizable, with the sizes remembered, so a user who needs more rows
   drags the split. The parameter list fills its screen.
3. **The clean-room rule.** Drone Configurator's code may come here (MIT into GPL-3.0). Nothing written here, after
   reading MP's source, may go back. Keep the two repositories, and ideally the people or sessions working in them,
   apart, or move the shared kit into its own MIT package that only receives changes written without reference to MP.

## Order of work

1. Electron shell, `utilityProcess` backend and the typed `MessagePort` contract; Drone Configurator's frontend running
   in it unchanged.
2. The telemetry frame path and the multi-vehicle store, with their budgets.
3. Docking (dockview), floating windows, and the screen routes in MP's order.
4. Screen-spec extractor, `ParamForm`; then the Config/Setup pages in bulk.
5. Flight Data and Flight Planner to parity; log browser (uPlot); 3D view.
6. Accessibility pass (keyboard reach, focus, screen-reader labels).
