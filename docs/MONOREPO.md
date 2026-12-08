# Monorepo structure (Electron + Vue)

Date: 2026-12-06. Builds on `ELECTRON-UI.md`.

## Principles

1. **Apps are thin; packages hold the logic.** An app wires packages together for one process. It doesn't implement
   protocols, parsing or screens' business rules.
2. **Each package declares the environment it runs in**, and the compiler enforces it:

   | Environment | Allowed | Enforced by |
   |---|---|---|
   | `pure` | ECMAScript only: no Node, no DOM. Runs in the backend, in workers, in the renderer, in tests, and in a browser build | `tsconfig`: `lib: ["ES2023"]`, `types: []` |
   | `node` | Node APIs and native modules (`serialport`, `better-sqlite3`) | `types: ["node"]` |
   | `dom` | Browser APIs and Vue | `lib: ["ES2023", "DOM"]` |

   Keeping the vehicle and protocol code `pure` keeps the browser-app option (Web Serial) open at no cost.
3. **The UI never talks MAVLink.** Renderers know the contract, not `mavlink` or `vehicle`. The backend owns the truth
   (`ELECTRON-UI.md`).
4. **A package exists for a reason:** a different runtime environment, a different set of dependencies, or a part worth
   testing on its own. Not one package per folder.
5. **Licence by package.** Every package starts MIT; one that uses Mission Planner as a source becomes GPL-3.0 and
   stays so; an MIT package never depends on a GPL one (checked in CI); the apps are GPL-3.0 (decided 2026-12-06).
   The rules and the expected split are in `LICENSING.md`.

## The tree

```
flight-deck/
├─ apps/
│  ├─ gallery/        The design system's living style guide (Drone Configurator's Gallery screen, grown up):
│  │                  every component in every state. Runs in a browser, no Electron.
│  ├─ desktop/        Electron main process + preload: windows, menus, native dialogs, updater,
│  │                  electron-builder config. Spawns the backend, hands out MessagePorts.
│  ├─ backend/        utilityProcess entry: builds the services, serves the contract.
│  ├─ ui/             Vue app (renderer): routes, screens, docking layout, app state.
│  └─ cli/            Headless tools on the same packages: log conversion, param diff/apply,
│                     SITL runs, tlog replay. Also the fastest way to test the core without Electron.
│
├─ packages/
│  │  ── pure: protocol and domain ──
│  ├─ mavlink/        Framing, generated dialects, CRC, signing, tlog read/write.
│  ├─ vehicle/        A vehicle session over any byte stream: heartbeat, params (list/FTP),
│  │                  mission/fence/rally, FTP, log download, calibrations, commands with acks,
│  │                  camera/gimbal; the state model (MP's CurrentState); multi-vehicle routing.
│  ├─ telemetry/      Coalescing and deltas (the reactive path) and the frame-buffer layout
│  │                  (the frame path): writer for the backend, reader for the UI.
│  ├─ mission/        a mission as it is edited: items, command fields, edits with undo, problems; waypoint files
│  ├─ fuzzy/          how well letters typed are found, in order, in a name
│  ├─ numbers/        numbers as a person reads them (rounded) and as a file keeps them (exact)
│  ├─ mav-commands/   MAV_CMD metadata for the planner (names, parameter labels, units, frames):
│  │                  data the UI needs without depending on `vehicle`.
│  ├─ param-metadata/ Parsing ArduPilot's apm.pdef.xml/json; types, ranges, enums, bitmasks.
│  ├─ logs/           DataFlash/BIN, tlog and ULog parsing; KML and MATLAB export. Worker-friendly.
│  │                  Graph expressions: a small, safe expression language with MAVExplorer-style
│  │                  helpers, replacing MP's IronPython evaluation (no Python scripting, see ESTIMATE.md).
│  ├─ geo/            Coordinates, UTM/projections, geoid, terrain sampling, polygons and clipping,
│  │                  splines, survey/corridor grid generation.
│  ├─ gps-inject/     RTCM3, u-blox and Septentrio configuration, NTRIP framing.
│  ├─ dronecan/       Generated DSDL types; node list, params, firmware update, file server.
│  ├─ firmware/       Manifest, firmware selection, bootloader upload protocol (over a byte stream).
│  ├─ sim/            Simulated autopilot (demo mode, tests): the far end of any byte stream.
│  ├─ commands/       The command machinery without a UI: registry and `invoke` (argument checks,
│  │                  preconditions, confirmation, trace), `.ask` pairs, palette ranking, the recent
│  │                  list, the keymap (chords, scopes, overrides, conflicts). Its Vue parts are ui-commands.
│  ├─ telemetry/      The frame path: the layout of the frame of fast-moving values per vehicle
│  │                  (attitude, position, HUD), the backend's writer and the UI's reader.
│  │
│  │  ── node: the backend's world ──
│  ├─ transports/     Byte streams: serial, UDP, TCP, NTRIP, WebSocket, BLE; port listing,
│  │                  auto-connect and baud probing. The only home of `serialport`.
│  ├─ tiles/          Map tile service: providers, HTTP fetch with limits, SQLite cache, offline prefetch.
│  ├─ video/          GStreamer/FFmpeg pipelines to encoded frames for WebCodecs; recording.
│  ├─ sitl/           SITL download, launch and lifecycle per OS; swarm.
│  ├─ storage/        Settings, per-vehicle caches, recent files, log folders; paths per OS.
│  │
│  │  ── the seam ──
│  ├─ contract/       pure: the backend ↔ UI API: request/response, events, subscriptions,
│  │                  as TypeScript types plus runtime validators. Both sides depend on it.
│  ├─ ipc/            pure: the contract's runtime over a MessagePort (both ends), with
│  │                  timeouts, cancellation, backpressure and transferables.
│  │
│  │  ── dom: the renderer's world ──
│  ├─ design/         Drone Configurator's look and feel as a library: tokens, fonts, icons,
│  │                  the kit's components, the safety-confirmation patterns, the app frame.
│  │                  Domain-free: no MAVLink, no vehicle, nothing from MP. Detailed below.
│  ├─ ui-instruments/ HUD, gauges, HSI, attitude: canvas components that read the frame buffer
│  │                  in their own requestAnimationFrame loop.
│  ├─ ui-map/         Map engine (from Drone Configurator), tile client, layers: vehicles,
│  │                  trails, mission, fence, rally, ADS-B, survey polygons; editing tools.
│  ├─ ui-charts/      uPlot wrappers: live graphs and the log browser.
│  ├─ ui-forms/       ParamForm, field types bound to param-metadata, page descriptors.
│  ├─ ui-commands/    The Vue side of commands: the palette, CommandButton, the key handler,
│  │                  the shortcut settings. Generic: the catalogue is in apps/ui/src/commands.
│  │
│  │  ── shared configuration and testing ──
│  ├─ config/         tsconfig bases (pure/node/dom), ESLint (@padcom configs), Vitest presets.
│  └─ testing/        Fixtures (tlogs, BIN logs, param files), SITL harness, Playwright helpers.
│
├─ tools/
│  ├─ mp-extract/     MP's Designer files, English .resx and code-behind setup() calls to screen
│  │                  specs (JSON). TypeScript, with a parser for the Designer's machine-generated
│  │                  subset of C# (no .NET). GPL-3.0.
│  ├─ mavlink-gen/    Message definitions to packages/mavlink's generated code.
│  └─ dsdl-gen/       DSDL to packages/dronecan's generated code.
│
├─ specs/             Screen specs (JSON) extracted from MP, then edited; checked in, so a changed MP screen shows as a diff.
├─ e2e/               Playwright on Electron: simulator suite (every PR), SITL suite.
└─ docs/
```

## The design system: `packages/design`

Mission Planner keeps Drone Configurator's look and feel. Drone Configurator's frontend already keeps it in a few
clear places, so the library is mostly a move, not a rewrite.

| What | Source in Drone Configurator |
|---|---|
| Tokens: colour, space, type, radii, control height; the WCAG AA contrast test | `assets/styles/tokens.css`, `palette.css`, `kit.test.ts`, `controlColours.test.ts` |
| Fonts: IBM Plex Sans and IBM Plex Mono | `@fontsource/ibm-plex-*`, `fonts.css` |
| 31 kit components with their tests | `components/ui` |
| Generic styles | `kit.css`, `surfaces.css`, `panels.css`, `forms.css`, `feedback.css`, `dialog.css`, `dataTable.css`, `pane.css`, `sectionNav.css` |
| Rules: the one accent, status colours only with icon or text, 44 px controls, no page scrolling from 1000 px, safety confirmations, copy | The "Design rules" section of its `CLAUDE.md` |
| The style guide | `screens/Gallery.vue` |

### Inside the package

```
packages/design/
├─ LICENSE             GPL-3.0 for the repository as a whole; each package has its own (MIT or GPL-3.0)
├─ README.md           The design rules (from Drone Configurator's CLAUDE.md), the only place they're written
├─ tokens/
│  ├─ tokens.json      The single source of truth: colours, space, type, radii, control height
│  ├─ tokens.css       Generated: CSS custom properties for components and screens
│  ├─ tokens.ts        Generated: the same values for canvas code (HUD, map, charts can't read CSS cheaply per frame)
│  └─ contrast.test.ts Every text/background pair meets WCAG AA
├─ fonts/              IBM Plex Sans and Mono, bundled (no network fonts in Electron)
├─ icons/              The icon set and `Icon`
├─ styles/             Base, kit, surfaces, forms, feedback: generic CSS only
├─ components/
│  ├─ controls/        Button, CommandButton, Checkbox, Toggle, Select, TextInput, SegmentedControl, Tabs, EnumField
│  ├─ surfaces/        Panel, Pane, PageSplit, SplitPane, DropPanel, SectionNav, SectionLabel, StatCell, Badge,
│  │                   Banner, EmptyState, ProgressBar
│  ├─ overlays/        Dialog, Popover, Menu, ContextMenu, Tooltip, toasts
│  ├─ data/            DataTable (windowed, sort, resize, filter, keys)
│  ├─ safety/          HoldButton, SecondPress, TickUnlock, SafetyConfirm, refusal toasts
│  └─ frame/           The app frame: Rail, TopBar slots, the no-page-scroll layout. It takes content and knows
│                      nothing about vehicles
├─ docking/            Dockview themed with the tokens, so floating panels look like the rest
├─ i18n/               The kit's own strings ("Hold to confirm", "Cancel"). Drone Configurator's languages stay
│                      (it shares the package); Mission Planner uses English only
└─ index.ts
```

Rules for the package:
- **Domain-free.** It depends on Vue and nothing else in the repository (`config` for tooling only). No contract, no
  `mav-commands`, no parameter metadata. `EnumField` takes a list of named values; it doesn't know where they come
  from.
- **Internal only.** Apps and packages use it as a `workspace:` dependency; it's never published, and Drone
  Configurator doesn't use it. Drone Configurator's kit is copied in once as the starting point; from then on the
  package is Flight Deck's own and develops independently.
- **Screen-specific styles stay with the screens.** `plan.css`, `params.css`, `setup.css`, `fly.css`, `logs.css` and
  the like go to `apps/ui`, rewritten with the tokens. The kit gets only what two or more screens share.
- **A missing control is added to the kit**, not to a screen (Drone Configurator's rule, kept).
- **The other `ui-*` packages draw with the tokens.** HUD, map layers and charts take their colours from `tokens.ts`.
  The cyan accent, the magenta route and the status colours mean the same on canvas as in the DOM.
- **Checked visually:** Playwright screenshots of `apps/gallery`, one per component and state. A changed
  pixel is a reviewed diff.

### Decided 2026-12-06

- **One theme: Drone Configurator's dark theme.** No light or high-contrast theme, and no `[data-theme]` switch.
- **One control height, 44 px, tables included.** No compact rows and no density option. Where a table needs more rows,
  its pane is resized (see the table below).
- **English only** (until 2026-12-08: now see R11). No translations and no RTL. The app's strings still go through vue-i18n with a single `en`
  catalog in `apps/ui`, because the reused Drone Configurator components already call `t()`. That costs nothing and
  keeps the code the same shape as Drone Configurator's. `packages/i18n` and `tools/resx-to-i18n` are gone.

### Where Mission Planner needs more than Drone Configurator has

These are additions to the system, not changes to its look:

| Need | Addition |
|---|---|
| The Planner's waypoint grid, the full parameter list: hundreds of rows | No new row height: `DataTable` rows stay at `--control-height` (44 px), decided 2026-12-06. Room for more rows comes from **resizable panes**: `SplitPane` between map and grid on Plan, with the split remembered per user, minimum sizes (the map down to 240 px, as Drone Configurator's scrolling rule says), and a keyboard way to resize. Plus search, filters and keyboard navigation in the tables |
| Docking, floating windows | `docking/` (above) |
| MP's screen order (Data, Plan, Setup, Config, Simulation, Help) | The `Rail` takes the app's list. The kit fixes the look, not the screens |

## Who may depend on whom

```
apps/desktop ──► ipc, contract                      (never vehicle, never ui-*)
apps/backend ──► node packages, pure packages, ipc, contract
apps/ui      ──► dom packages, ipc, contract, and these pure ones only:
                 geo, mav-commands, param-metadata, telemetry (reader)
apps/cli     ──► node and pure packages

node packages ──► pure packages
design        ──► vue only
dom packages  ──► design, pure packages (the list above), other dom packages
pure packages ──► pure packages only; no cycles
contract      ──► nothing but types from pure packages
```

Rules that keep the separation real:
- **`design` depends on nothing in the repository.** Everything visual depends on it.
- **`vehicle` and `mavlink` never reach the UI.** If a screen needs something, it's in the contract.
- **Native modules only in `transports`, `tiles`, `video`, `storage`.** Every other package installs and tests without a
  native toolchain.
- **`apps/desktop` holds no app logic.** It can be replaced (by a browser shell, for example) without touching anything
  else.
- The rules are checked in CI with **dependency-cruiser**: layers, the UI's allow-list, no cycles. The per-environment
  `tsconfig` catches a Node import in a `pure` package at compile time.

## Where existing code lands

| From | To |
|---|---|
| Drone Configurator `components/ui`, `lib/ui`, tokens, fonts, generic styles, Gallery | `design` (MIT), `apps/gallery` |
| Drone Configurator `components/shell` | Frame layout to `design/components/frame`; the vehicle and link content to `apps/ui` |
| Drone Configurator command palette and keymap (`useCommandPalette`, `useCommandKeys`) | `packages/commands` (the machinery, pure) and `ui-commands` (its Vue parts); the commands themselves to `apps/ui` |
| Drone Configurator `components/map`, `lib/map` | `ui-map` |
| Drone Configurator `components/fly/hud` and cards | `ui-instruments` |
| Drone Configurator `components/charts`, `lib/charts` | `ui-charts` |
| Drone Configurator `components/fields`, `components/params` | `ui-forms` |
| Drone Configurator screen CSS (`plan.css`, `params.css`, `setup.css`, …) | `apps/ui`, next to the screens |
| Drone Configurator `src/lib/params`, metadata download | `ui-forms`, `param-metadata` |
| Drone Configurator `src/backend` (client), contracts | `ipc`, `contract` |
| pikoc-mavlink (translated from Pikoc) | `mavlink`, `vehicle`, `sim` |
| Drone Configurator Pikoc backend (translated) | `vehicle`, `transports`, `tiles`, `storage` |
| MP `ExtLibs/ArduPilot`, `Comms` | `vehicle`, `transports` (ported, GPL-3.0) |
| MP `ExtLibs/Utilities` | `geo`, `logs`, `gps-inject`, … by topic (ported, GPL-3.0) |
| MP `ExtLibs/DroneCAN`, `px4uploader` | `dronecan`, `firmware` (ported, GPL-3.0) |
| MP `GCSViews`, `Controls` | `apps/ui` screens and `ui-*` packages, via `specs/` (GPL-3.0) |

Everything from Drone Configurator and pikoc-mavlink is copied in once; after that the projects are independent. No
package is published: they're all `workspace:` dependencies of the apps.

## Tooling

- **pnpm workspaces** (as in Drone Configurator), with `workspace:*` dependencies. Internal packages stay private, all at
  version `0.0.0`; the app has the one real version.
- **Source-only internal packages:** `"exports": { ".": "./src/index.ts" }`. Vite (ui), esbuild/Vite (backend, desktop
  main and preload) and Vitest consume TypeScript directly, so there's no per-package build step and no stale `dist`.
  Type checking with `tsc -b` over project references.
- **Vitest projects** at the root: one project per environment (`pure` runs in Node without DOM globals, `dom` in jsdom
  or the browser runner).
- **No Turborepo/Nx at the start.** `pnpm -r --filter` is enough. Add Turborepo's cache when CI time asks for it.
- **electron-builder in `apps/desktop`**, one job per OS and architecture (six). Native modules rebuilt for the Electron
  ABI in that job.

## CI

| Job | Where |
|---|---|
| Lint, typecheck, dependency rules, unit tests | Linux, every PR |
| Design: token contrast test, gallery screenshots | Linux, every PR |
| `pure` package tests also under the browser runner | Linux, every PR (keeps the browser option alive) |
| e2e against the simulator (Playwright on Electron) | Linux, macOS, Windows, every PR |
| e2e against SITL | Linux every PR; macOS and Windows nightly |
| Packages for six targets | On tags and nightly. Each package is started once and smoke-tested |
| Dependency licences against the allow-lists; no MIT package depends on a GPL one (`LICENSING.md`) | Linux, every PR |
| `mp-extract` re-run against MP upstream | Weekly. A spec diff means an upstream screen changed |

## First steps

1. Skeleton: `apps/desktop`, `apps/backend`, `apps/ui`, `packages/contract`, `packages/ipc`, `packages/config`, with
   the dependency rules and the three environments in CI from day one. It's much cheaper to start strict than to
   untangle later.
2. Translate pikoc-mavlink into `mavlink`/`vehicle`/`sim`, and run its tests against the simulator from `apps/cli`.
3. `packages/design` and `apps/gallery` from Drone Configurator's kit, tokens and Gallery, with the contrast test and
   the screenshot suite. Then Drone Configurator's map and HUD into `ui-map` and `ui-instruments`, drawing with
   `tokens.ts`. Get the Flight Data screen running against `sim` end to end.
4. `tools/mp-extract` and `specs/`, then `ui-forms`, then the Setup/Config pages in bulk.
