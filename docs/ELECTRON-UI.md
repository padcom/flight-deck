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
  └─ renderer: main window      the screens
       └─ undocked windows      HUD or map on a second monitor, drawn by the main window's page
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

**How the frame path is built** (decided 2026-12-06, built the same day):
- **Transport: a compact binary frame on a second `MessagePort`, not a `SharedArrayBuffer`.** A `SharedArrayBuffer` can't
  be shared between processes: shared memory is per agent cluster, and the backend (a `utilityProcess`) and the renderer
  are separate processes, so a `MessagePort` would at best copy it (and the renderer would need cross-origin isolation to
  have one at all). Routing it through main would put main in the path, which "Processes" rules out. So main makes two
  `MessageChannelMain`s and hands one end of each to the backend and to the window (`apps/desktop/src/main.ts`); the
  second channel carries only frames. A transferable `ArrayBuffer` per frame would save a copy of ~1.6 kB; not worth it.
- **The frame** (`packages/telemetry`, pure, MIT): one `Float64Array` of 202 numbers, a header (layout version, slot
  count) and 8 slots of 25 numbers, one per vehicle (4 are the budget). A slot is the system id, a sequence number, when it
  was written, then the attitude (roll, pitch, yaw, their speeds, its time), the position (lat, lon, altitude above mean
  sea level and above home, velocities north, east, down, heading, its time) and the HUD's values (airspeed, ground
  speed, climb, throttle, heading, its time). Degrees, metres, metres per second; a time of 0 is a part not heard yet, NaN
  an unknown value. `FrameWriter` is the backend's side, `FrameReader` the UI's.
- **The backend** writes a vehicle's slot as ATTITUDE, GLOBAL_POSITION_INT and VFR_HUD arrive (`apps/backend/src/link.ts`),
  and sends the whole frame when it changed, at most `FRAME_HZ` (60) times a second: the latest values, never a queue.
- **The rate:** every vehicle heard is asked for ATTITUDE at 50 Hz (`MAV_CMD_SET_MESSAGE_INTERVAL`), always, not only
  while a HUD is shown: the frame path is what the HUD and the map draw from, and asking again when a pane opens would add
  a round trip and a state to get wrong. The other streams stay at `STATE_HZ` (`REQUEST_DATA_STREAM`). On a slow radio
  that is about 2 kB/s of ATTITUDE per vehicle; when a telemetry radio is tested (D29), the rate becomes a link setting
  (`LinkOptions.attitudeHz`, 0 leaves ATTITUDE to the streams).
- **The UI** keeps the last frame in one `FrameReader` (`apps/ui/src/backend/frames.ts`), outside Vue. The HUD
  (`ui-instruments`' `Hud`, given a `frame` source) and the map's vehicle marker (`ui-map`'s `MapOverlay`, given a source
  with `frame`) read the selected vehicle's slot in their own `requestAnimationFrame` loop (`design`'s `useFrameLoop`) and
  write the moving parts straight into their SVG: the horizon's roll and pitch, the speed, altitude and heading numbers,
  the marker's place and heading. Whether a value is stale, the mode, armed, the battery and the GPS stay on the reactive
  path; after Vue re-renders a component, its next animation frame draws again.

### Commands: everything the user can do is a command

Decided 2026-12-06. The application is **command-driven**. Every action, without exception, is a command with an id,
and the one way to perform it is `invoke(id, args)`. That covers vehicle actions (arm, change mode, takeoff), data
operations (read the parameter list, write the modified parameters, read and write the mission, download a log),
navigation (switch to a screen or page, open a tab, focus the map, toggle a pane), editing (add a waypoint, delete the
selected rows, undo), files (open, save, export) and the app itself (open settings, open the palette).

**What a command is** (Drone Configurator's `Command`, extended):
- `id` (stable, dotted: `params.write-modified`, `nav.config.extended-tuning`, `vehicle.mode.loiter`), label,
  group, search keywords.
- **Arguments,** typed and optional: `params.select { name }`, `vehicle.mode { mode }`, `mission.goto { seq }`. A
  command with arguments can appear in the palette as several entries (one per mode, one per parameter) and be bound
  to a key with fixed arguments ("Ctrl+L = vehicle.mode { mode: LOITER }").
- **Preconditions** (`isEnabled`): connected, disarmed, something selected, a log loaded. A command that can't run
  says why; buttons and menu items bound to it are disabled with the same reason.
- `dangerous` (confirmation, never promoted in the recent list), a popularity weight, and a default key binding
  (optional).
- `run(ctx, args)`: it talks to the backend through the contract, or changes UI state. Nothing else does.

**Commands that need input the user has to give: a pair.** Decided 2026-12-06. When a command needs arguments that
can't be taken from the context (an altitude, a waypoint number, a radius, a file name), there are two commands:
- **The command itself takes the arguments:** `vehicle.change-altitude { alt }`, `mission.goto { seq }`,
  `params.set { name, value }`. It never asks. It's what key bindings with fixed arguments, the trace, tests and other
  commands use.
- **An asking command** with the same id plus `.ask` (`vehicle.change-altitude.ask`) takes no arguments. It opens a
  dialog, and the dialog's OK runs `invoke('vehicle.change-altitude', { alt })`. That's what buttons and menus bind to,
  and what the palette lists.

Arguments that *are* obvious from the context don't need a dialog: the selected rows, the current vehicle, the
parameter that's open. "Go here" on the map has its position from the click.

Rules for the pair:
- **The dialog comes from the argument schema** (types, units, ranges, defaults, enumerations), rendered by the same
  `ui-forms` fields as the parameter pages. A command can supply its own dialog where a form isn't enough (a position
  picked on the map, a file chooser).
- **Prefilled** from the current state (the current altitude) or the values used last time for that command.
- **Validated** in the dialog against the schema, and again by the command, which never trusts its caller.
- **Preconditions are checked twice:** the asking command can't open when the real one couldn't run, and OK runs the
  real one through `invoke`, which checks again (the vehicle may have armed while the dialog was open).
- **Confirmation once.** For a dangerous command, the dialog's OK button is its confirmation (it says what will happen,
  with the kit's hold-to-confirm where the kit uses it), and the dialog passes that on so `invoke` doesn't ask a
  second time. A key bound directly to the real command still gets the confirmation.
- **In the palette,** the asking command is listed; the real one isn't (unless it has fixed arguments, like one entry
  per flight mode). The recent list records the asking command, and the dialog remembers the values.
- **A shortcut** can be bound to either: to the asking command (Ctrl+Alt+A opens "Change altitude") or to the real
  one with fixed arguments (Ctrl+Alt+5 = change altitude to 50 m).

**How the rest of the UI relates to commands:**
- **Buttons, menus, toolbars, context menus, keys and the palette all call `invoke`.** A button is a view of a
  command: `<CommandButton command="params.write-modified" />` takes its label, disabled state, reason and shortcut
  hint from the command. There are no click handlers that do work on their own.
- **Enforced:** an ESLint rule forbids importing `ipc`/`contract` clients in components; only `apps/ui/src/commands/`
  may. Navigation goes through `nav.*` commands, not `router.push` in components (also linted).
- **Reading isn't a command, acting is.** Components still read state reactively (telemetry, the parameter table's
  rows). Refreshing it ("Read parameters") is a command.
- **One trace.** Every `invoke` is logged with its args and result, which gives a session history, makes bug reports
  reproducible, and lets e2e tests drive the app by command id as well as by clicks.
- **Where they live:** the machinery (registry, `invoke`, preconditions, keymap, palette ranking, recent list) is
  `packages/commands`, pure and generic; its Vue parts (the palette, CommandButton, the shortcut settings) are
  `packages/ui-commands` (`design` depends on nothing in the repository). The catalogue is `apps/ui/src/commands/`, one file per area (`nav`,
  `vehicle`, `params`, `mission`, `logs`, `tools`, `app`), each with tests.

**Keyboard shortcuts:**
- Any command can have a key binding, including a command with fixed arguments. Some have defaults; the user can
  add, change or remove any of them in **Config › Keyboard shortcuts**: a searchable list of every command with its
  binding, "press the new keys" capture, conflict detection (shows which command already has the keys and offers to
  move them), reset one or all to the defaults, and export/import as a file.
- Bindings are stored in the user's settings as overrides of the defaults, so new defaults in an update still arrive.
- **Scopes:** a binding is global or belongs to a screen or pane (Plan's table, the map), and the most specific scope
  wins. Typing in a text field never triggers an unmodified key.
- **Safety:** dangerous commands can be bound only to a key with a modifier, and still ask for their confirmation.
- The palette shows each command's binding, and the shortcut list is also a command (`app.shortcuts`).

### State

- **The backend owns the truth:** connections, vehicles, parameters, missions, downloads. The renderer holds
  projections plus pure UI state (selection, filters, layout).
- **Several vehicles on one link** (built 2026-12-06): the backend follows every vehicle heard on the link, one session per
  system id (`apps/backend/src/session.ts`: its state, parameters, controls and its own lost-link watchdog), ignoring
  ground stations and components that aren't autopilots (`MAV_AUTOPILOT_INVALID`). The first vehicle heard is selected;
  `vehicle.select { system }` selects another (the connection bar offers the vehicles when more than one is heard). The
  link's state is the selected vehicle's (`lost` when it isn't heard, while another may be). Requests act on the
  selected vehicle unless they name one (`system`); `vehicle.state` and `vehicle.message` events carry the system id;
  `vehicle.list` says which vehicles are heard and which is selected. The parameter events are the selected vehicle's (the
  backend keeps each vehicle's parameters; the UI's store reads the selected one's again when the selection changes).
  The simulator runs several vehicles on one link behind packages/mavlink's router (`{ kind: 'sim', vehicles }`,
  packages/sim's `SimulatedFleet`).
- One composable per concern (`useVehicle(id)`, `useParams(id)`, `useMission(id)`), as Drone Configurator does. Add
  Pinia only if devtools inspection of the stores becomes worth it.
- **Every write is a command with a read-back.** The UI shows pending → confirmed / changed by the vehicle / failed. It's
  never optimistic for anything the vehicle owns. Drone Configurator's verified parameter writes are the model.

### Screens: MP's organisation, web-native layout

As in the NetBeans plan: keep MP's **information architecture**, not its pixels.

| MP | Vue/Electron |
|---|---|
| Data, Plan, Setup, Config, Simulation, Help | Top-level routes, the same order and names |
| Flight Data's HUD, tabs and map | A dockview layout with three panels, MP's arrangement as the default, saved per user; any panel can float into its own window (built 2026-12-06: the kit's `DockLayout`; see below) |
| Flight Planner's map, waypoint grid and side panel | Map panel, virtualised grid panel (the kit's `DataTable`, one column set per `MAV_CMD`), side panel |
| Setup/Config navigation | Two routes, Setup and Config, each a navigation with search (the kit's `SearchNav`) over MP's page tree (`specs/pages.json`: titles, parents, and conditions on the vehicle's type and parameters); a page is `nav.page { page }` |
| Messages | A panel with filter and copy. Safety alerts stay on the HUD |
| Calibrations, initial setup, firmware | Step-by-step flows with the kit's safety confirmations |
| Planner settings, key bindings | A Settings route; Drone Configurator's rebindable keymap and command palette |
| The hidden "temp" testing screen (Ctrl+F, or "Testing Screen" in Config > Planner): about 60 unrelated tool buttons on one form | **No screen.** Each kept tool is a command in the command palette, reachable from anywhere (decided 2026-12-06). See below |

**How docking is built** (2026-12-06): a panel's own window is dockview's pop-out, a `window.open` of an empty page
(`popout.html`) that the main window's page draws into, not a second renderer with ports of its own. The panel keeps its
state, needs no second copy of the stores, and goes back to its place when its window is closed. It asks three things:
- **The built UI is at `flight-deck://app/`,** not `file:`, which has no origin (dockview refuses to pop out of it). The main
  process serves it, and lets the page open `popout.html` only; a web link opens in the browser.
- **Flight Data stays mounted** while Setup or Config is shown, or its windows would close.
- **The main window isn't throttled** when it is covered, since it draws the others.

Confirmations, toasts and the keys are the main window's, also for a button pressed in a panel's own window.

**What the Flight Planner has** (2026-12-06): the mission on the map and in the grid, edited with undo; read from the vehicle,
written to it and read back to check; waypoint files (QGC WPL 110). `packages/mission` is Drone Configurator's plan editor; a
command it doesn't name is kept and edited as plain numbers. A write while armed is held to confirm. Still to come: fence and
rally points, terrain and the elevation profile, polygons and surveys, the mission on Flight Data's map.

**What the Quick view has** (2026-12-06): Mission Planner's grid (two columns of three at first), each cell's value chosen with a
double click from `apps/ui/src/flight/fields.ts`, rows and columns from the right button's menu, kept in the window's storage.
Values nothing else in the app uses come as `VehicleState.values`, by name (`packages/vehicle/src/values.ts`).

**What the Actions view has** (2026-12-17): groups of buttons, one level deep (a group holds actions, never another group), kept
in the window's storage (`apps/ui/src/flight/actionsLayout.ts`); Mission Planner's at first. An action is a command with, when it
takes some, fixed arguments, and an optional name for its button; a pair's asking command (`<id>.ask`) asks each time instead.
A flight mode's button remembers the kind of vehicle whose mode number it is, and shows only for that kind; `vehicle.mode`
without a mode is the chooser of all the vehicle's modes. The layout is edited on Config's own page `config.actions`
(`ActionsPage.vue`), reached also with `actions.configure`, the gear on the Actions tab's bar; every change is an `actions.*`
command. Its dialog draws the arguments with the kit's `ArgsFields`, the fields of the asking commands' dialog.

### The testing screen becomes commands

MP's Ctrl+F screen is a grab-bag: calibration shortcuts, swarm and follow-me, GPS and NMEA outputs, log sorting and
conversion, map-cache chores, signing, bootloader update, and developer tests. In the rewrite there's no such screen.
Every tool that survives is a **command** registered with `packages/commands`: it has a name, a group, search keywords,
an optional key binding, and a precondition (connected, disarmed, a log loaded). The palette (Ctrl+K and a header
button) shows only the commands whose preconditions hold, and says why the others are unavailable. Commands that
need input open a small dialog or a docked panel; destructive or vehicle-affecting ones use the kit's safety
confirmations.

Triage (accepted 2026-12-06):
- **Keep as commands:** force accel/compass calibration, reboot, safety-switch toggle, bootloader update, message
  intervals, signing setup, QNH/baro height, parameter restore, GPS passthrough, NMEA/MAVLink forwarding, follow-me,
  log sorting, splitting and anonymising, map-cache clearing.
- **Commands that open a real screen** where one exists anyway: MAVLink inspector and FFT (Tools), swarm
  (multi-vehicle, a later release), log tools (Logs), custom imagery and offline maps (map layers).
- **Drop:** developer tests and diagnostics (struct speed test, thread dump, lock-up simulation, packet-byte parser,
  parameter-metadata generation, firmware ripping, driver cleanup), and anything tied to dropped scope (Python,
  translations and their editor, legacy flashing).

### What the palette lists, and in what order

Decided 2026-12-06. The palette is Drone Configurator's (`packages/commands` for the machinery, `ui-commands` for its Vue parts, the commands registered
by `apps/ui`), with one change: the order of the commands that weren't used recently.

**What's in it:**
- **Commands:** every screen and page (navigation), every vehicle action (arm, modes, takeoff, reboot), the former
  testing-screen tools, file actions.
- **Parameters**, as in Drone Configurator: a parameter provider searches names, descriptions and everyday words.
  Picking one opens the Full parameter list with the search cleared and the group on All, and selects that parameter,
  so its detail pane shows it ready to edit. Parameters appear only once something is typed (at least two characters)
  and at most a fixed number of them, so they never bury the commands.

**The order, top to bottom:**
1. **Recently used entries**, the one used last first: commands **and parameters**. A persistent LRU list of at
   most 20 entries (a command id plus its arguments, so a parameter is `params.select { name }`), stored in the user's
   settings (Drone Configurator's `useCommandUsage`, extended with arguments: an entry used again moves to the top,
   the oldest falls off, one that no longer exists, such as a parameter the connected firmware doesn't have, is
   skipped). Dangerous commands (reboot, disarm, motor test, force calibration) are never
   promoted, so Enter in an empty palette can't run one by habit.
2. **The other commands, most widely used first.** Every command gets a fixed popularity weight in its definition, set
   by us (connect, the main screens, arm/disarm, the common modes, Write mission and Read parameters near the top;
   rare tools and chores at the end). Commands with equal weight are sorted by label. This replaces Drone
   Configurator's purely alphabetical order.
   Navigation commands (every screen and page) are among them, so the palette is also the quickest way around. There's no telemetry: the weights are a judgement, reviewed when commands
   are added.
3. **Parameters** not used recently, always last, starred ones first, then by how well they match (name, then description, then
   everyday words, then a close match).

**With a query,** how well a command matches comes first (the label starts with it, then a word starts with it, then it
contains it, then a keyword or description matches); within the same quality, the order above applies: recent, then
popular, then label. Recently used parameters that match rank with the recent entries; the other parameters stay below
all matching commands.

**Unavailable commands** (preconditions not met) stay in their place, dimmed, with the reason, as in Drone Configurator.

### Forms from data, not by hand

- **A screen spec per screen**, extracted from MP's Designer files, English `.resx` and code-behind `setup(...)` calls by
  `tools/mp-extract` (TypeScript, with a parser for the Designer's machine-generated subset of C#: no .NET, decided
  2026-12-06), then edited by hand where the design boards differ. A spec lists groups, fields, labels, parameter names, ranges and
  actions. A generator turns it into a Vue SFC skeleton and i18n keys. The code-behind's logic moves to the backend or
  a command. Specs and the generated screens are GPL-3.0 (`LICENSING.md`).
- **Parameter pages as descriptors.** The ~20 mainly-parameter panels become descriptors (sections, parameters,
  overrides) rendered by one `ParamForm` component. It gets ranges, units, enumerations and bitmasks from ArduPilot's
  metadata, which Drone Configurator already downloads and caches.
- **Text:** English only (decided 2026-12-06). The spec's English labels become keys in one `en` catalog. No other
  languages and no RTL.

### Testing

- **Vitest** for composables, the kit and the generated forms.
- **Playwright with Electron** for end-to-end tests: against the simulated autopilot on every PR, and against SITL on
  Linux, macOS and Windows.
- Per screen, the **organisation checklist** generated from its spec (every group, field and action present, in order): `apps/ui/src/config/checklist.test.ts`, one case per page with parameter fields.
- **Performance budgets** in CI: cold start, screen switch, parameter filter keystroke, 1,000-row table scroll,
  700-item mission, HUD frame time with 4 vehicles at 50 Hz.
- **HUD frame time with 4 vehicles at 50 Hz** (`e2e/telemetry.e2e.ts`): the built app, the simulator with four vehicles on
  one link, each asked for ATTITUDE at 50 Hz; a probe in the page times every `requestAnimationFrame` callback and the
  interval between frames for 4 s, and counts how often the HUD's horizon moved. Measured 2026-12-06 on an Apple silicon
  Mac (a 120 Hz display): frame interval 8.3 ms median, 9.0 ms at the 95th percentile, 9.4 ms longest; drawing from the
  frame path 0.06–0.1 ms a frame on average, 0.2–0.3 ms at the 95th percentile, 0.4 ms longest; the horizon moved ~48
  times a second (the attitude's 50 Hz; the reactive path alone would be 10); no long tasks. The test's thresholds are
  generous for CI: 95th-percentile interval under 50 ms, mean drawing under 4 ms, the horizon moving over 20 times a
  second.

## Decisions to make with Drone Configurator's rules

Drone Configurator has rules that suit a configurator. Some don't suit a full ground station:

1. **One dark theme only.** Decided 2026-12-06: kept. Mission Planner has exactly Drone Configurator's theme, with no
   high-contrast or light theme.
2. **One control height, no density option.** Decided 2026-12-06: kept, tables included (44 px rows). The Plan screen's
   map/grid split and the other table panes are resizable, with the sizes remembered, so a user who needs more rows
   drags the split. The parameter list fills its screen.
3. **Licences.** Decided 2026-12-06: MP may be used as a source; packages that use it are GPL-3.0, the rest MIT
   (`LICENSING.md`). Drone Configurator's code is copied in once as a starting point; Flight Deck is a separate
   application and nothing is shared with Drone Configurator afterwards.

## Order of work

1. Electron shell, `utilityProcess` backend and the typed `MessagePort` contract; Drone Configurator's frontend running
   in it unchanged.
2. The telemetry frame path and the multi-vehicle store, with their budgets.
3. Docking (dockview), floating windows, and the screen routes in MP's order.
4. Screen-spec extractor, `ParamForm`; then the Config/Setup pages in bulk.
5. Flight Data and Flight Planner to parity; log browser (uPlot); 3D view.
6. Accessibility pass (keyboard reach, focus, screen-reader labels).
