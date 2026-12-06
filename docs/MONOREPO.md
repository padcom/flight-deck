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
5. **Licence by repository.** Everything here is GPL-3.0 (it's a port of MP). MIT code from Drone Configurator comes in
   as **external dependencies from their own repositories**, never as copies that get edited here. That keeps the
   clean-room flow one-way by construction.

## The tree

```
mission-planner/
├─ apps/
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
│  ├─ ui-instruments/ HUD, gauges, HSI, attitude: canvas components that read the frame buffer
│  │                  in their own requestAnimationFrame loop.
│  ├─ ui-map/         Map engine (from Drone Configurator), tile client, layers: vehicles,
│  │                  trails, mission, fence, rally, ADS-B, survey polygons; editing tools.
│  ├─ ui-charts/      uPlot wrappers: live graphs and the log browser.
│  ├─ ui-forms/       ParamForm, field types bound to param-metadata, page descriptors.
│  ├─ i18n/           Message catalogs (converted from MP's .resx), locale formatting, RTL helpers.
│  │
│  │  ── shared configuration and testing ──
│  ├─ config/         tsconfig bases (pure/node/dom), ESLint (@padcom configs), Vitest presets.
│  └─ testing/        Fixtures (tlogs, BIN logs, param files), SITL harness, Playwright helpers.
│
├─ tools/
│  ├─ mp-extract/     C#/Roslyn: MP's Designer files and .resx to screen specs (JSON).
│  │                  The only non-TypeScript project.
│  ├─ resx-to-i18n/   .resx to vue-i18n catalogs.
│  ├─ mavlink-gen/    Message definitions to packages/mavlink's generated code.
│  └─ dsdl-gen/       DSDL to packages/dronecan's generated code.
│
├─ specs/             Generated screen specs, checked in, so a changed MP screen shows as a diff.
├─ e2e/               Playwright on Electron: simulator suite (every PR), SITL suite.
└─ docs/
```

The UI kit (Button, Dialog, DataTable, HoldButton, …) is **not** in the tree. It moves out of Drone Configurator into
its own MIT repository and package, used by both projects. If that's not wanted, copy it once into `packages/ui-kit`.
From then on it's GPL here and must never be copied back.

## Who may depend on whom

```
apps/desktop ──► ipc, contract                      (never vehicle, never ui-*)
apps/backend ──► node packages, pure packages, ipc, contract
apps/ui      ──► dom packages, ipc, contract, and these pure ones only:
                 geo, mav-commands, param-metadata, telemetry (reader), i18n
apps/cli     ──► node and pure packages

node packages ──► pure packages
dom packages  ──► pure packages (the list above), other dom packages
pure packages ──► pure packages only; no cycles
contract      ──► nothing but types from pure packages
```

Rules that keep the separation real:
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
| Drone Configurator `src/lib/ui`, `components/ui` | The external MIT UI-kit package |
| Drone Configurator `src/lib/map` | `ui-map` (external MIT, or copied once) |
| Drone Configurator HUD and cards | `ui-instruments` |
| Drone Configurator `src/lib/params`, metadata download | `ui-forms`, `param-metadata` |
| Drone Configurator `src/backend` (client), contracts | `ipc`, `contract` |
| pikoc-mavlink (translated from Pikoc) | `mavlink`, `vehicle`, `sim` |
| Drone Configurator Pikoc backend (translated) | `vehicle`, `transports`, `tiles`, `storage` |
| MP `ExtLibs/ArduPilot`, `Comms` | `vehicle`, `transports` (ported) |
| MP `ExtLibs/Utilities` | `geo`, `logs`, `gps-inject`, … by topic |
| MP `ExtLibs/DroneCAN`, `px4uploader` | `dronecan`, `firmware` |
| MP `GCSViews`, `Controls` | `apps/ui` screens + `ui-*` packages, via `specs/` |

Whatever is translated from pikoc-mavlink **without reading MP** may also live as its own MIT package outside this
repository, so others (and Drone Configurator) can use it. Once a package here has been touched with MP's source as a
reference, it's GPL and stays here.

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
| `pure` package tests also under the browser runner | Linux, every PR (keeps the browser option alive) |
| e2e against the simulator (Playwright on Electron) | Linux, macOS, Windows, every PR |
| e2e against SITL | Linux every PR; macOS and Windows nightly |
| Packages for six targets | On tags and nightly. Each package is started once and smoke-tested |
| `mp-extract` re-run against MP upstream | Weekly. A spec diff means an upstream screen changed |

## First steps

1. Skeleton: `apps/desktop`, `apps/backend`, `apps/ui`, `packages/contract`, `packages/ipc`, `packages/config`, with
   the dependency rules and the three environments in CI from day one. It's much cheaper to start strict than to
   untangle later.
2. Translate pikoc-mavlink into `mavlink`/`vehicle`/`sim`, and run its tests against the simulator from `apps/cli`.
3. Bring in the UI kit as an external package; move Drone Configurator's map and HUD into `ui-map` and
   `ui-instruments`; get the Flight Data screen running against `sim` end to end.
4. `tools/mp-extract` and `specs/`, then `ui-forms`, then the Setup/Config pages in bulk.
