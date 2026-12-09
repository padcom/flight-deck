# Estimate: Flight Deck, a rewrite of Mission Planner

Date: 2026-12-06. Source analysed: `ardupilot/MissionPlanner` at `adbcb309d` (2026-12-03).
Target: Windows, Linux and macOS, each on x64 and arm64 (six targets).

The current plan and estimate come first. The analysis behind them follows: what's in Mission Planner's repository,
the Electron route, and the scope notes. (Earlier comparisons with other technologies are in the git history.)

## The current plan (2026-12-06)

### Decisions so far

| # | Decision | Where it's worked out |
|---|---|---|
| 1 | The rewrite lives in this repository, `flight-deck` (github.com/padcom/flight-deck) | |
| 2 | **Electron + TypeScript** end to end | "The Electron route" |
| 3 | **Vue 3 + Vite**, starting from Drone Configurator's frontend | `ELECTRON-UI.md` |
| 4 | A **pnpm monorepo**: thin apps, packages with a declared environment (`pure`/`node`/`dom`), the UI never talks MAVLink | `MONOREPO.md` |
| 5 | **Drone Configurator's look and feel**, copied in once, as its own package in the monorepo (`packages/design`, used only as a `workspace:` dependency, never published), with `apps/gallery` as the style guide. Flight Deck is a separate application; nothing is shared with Drone Configurator afterwards | `MONOREPO.md` |
| 6 | Screens keep **MP's organisation** (screens, tabs, groups, fields, actions, wording), not its pixels or look | `ELECTRON-UI.md` |
| 7 | **No Python scripting** (the Scripts tab and its API aren't ported) | "Scope decision: Python scripting" |
| 8 | **One theme:** Drone Configurator's dark theme. No light or high-contrast theme | `MONOREPO.md` |
| 9 | **English only:** no translations, no RTL. Strings still go through one `en` vue-i18n catalog (replaced 2026-12-08: see R11) | `MONOREPO.md` |
| 10 | **44 px rows and controls everywhere**, tables included. More rows come from resizable panes whose sizes are remembered | `MONOREPO.md`, `ELECTRON-UI.md` |
| 11 | **MP may be used as a source** for how features work. Packages that use it are **GPL-3.0**, the rest **MIT**; the apps are GPL-3.0. `packages/design` stays MIT and free of MP. (Replaces an earlier same-day decision for an MIT clean room) | `LICENSING.md` |
| 12 | **No testing screen.** MP's Ctrl+F "temp" form (~60 tool buttons) is replaced by commands in the command palette, available on every screen | `ELECTRON-UI.md` |
| 13 | **Palette order:** recently used commands first (persistent LRU, 20, parameters included), then the rest by a fixed popularity weight, then parameters, which open the Full parameter list on the picked one | `ELECTRON-UI.md` |
| 14 | **Command-driven:** everything the user can do, navigation included, is a command run through `invoke`; any command can have a key binding, configurable in Settings. Commands that need user input come in pairs: the command with arguments, and an `.ask` command whose dialog (generated from the argument schema) runs it | `ELECTRON-UI.md` |
| 15–22 | Scope: graph expressions built; video and multi-vehicle later; spoken alerts, HIL, legacy flashing, thumbnails, Dowding/Dronelogbook, MAVFTP drive and the extension API dropped; an AT7456E OSD editor; Copter first; testing-screen triage accepted; Lua scripting later | "Scope decisions (formerly open)" below |
| 23 | The product is called **Flight Deck** (not Mission Planner, whose name and logo aren't used) | `LICENSING.md` |
| 24 | **Hosting:** a public GitHub repository; CI on GitHub Actions; releases and auto-update through GitHub Releases | |
| 25 | **Map tiles:** OpenStreetMap and Esri World Imagery by default; keyed providers (Mapbox, MapTiler, Thunderforest, …) with the user's own key; custom WMS/XYZ URLs. No unofficial Google or Bing tiles | |
| 26 | **Minimum versions:** ArduPilot 4.4+; Windows 10 and 11; macOS 12+; Linux with glibc 2.31+ as AppImage and .deb | |
| 27 | **`mavlink` stays MIT:** pikoc-mavlink is its author's own reimplementation from the MAVLink definitions (only compared against node-mavlink) | `LICENSING.md` |
| 28 | **Unsigned builds for now:** no Apple or Windows signing; users override Gatekeeper and SmartScreen; no auto-update on macOS until signing is set up. Revisit before a wider release | |
| 29 | **Test hardware available:** flight controllers, GPS/RTK/DroneCAN peripherals, an analog OSD (AT7456E) setup. No telemetry radio: radio links and SiK configuration are tested against SITL and a serial loopback until one is available | |

Follows from the target and the decisions: no Android/iOS (Xamarin) build, no ResEdit (translation editor), no theme
editor.

### The estimate (person-weeks, senior developer, tests included)

This is itemised for the Electron route with all decisions applied, rather than derived from the coarse figures
further down. What moved it:
- **Itemising** showed more UI work than the coarse figure did. Much of what Drone Configurator has is partial (its
  parity matrix), so it's a head start rather than finished screens: ~150–240 pw for a GPL port.
- **MP as a source** (decision 11): behaviour, quirks and screen specs are read and ported from MP rather than worked
  out from documentation and SITL. (A clean room, briefly decided and then reversed, would have added about 10–12 %.)
- **The command layer** (decision 14) adds 2–4 pw.
- **The scope decisions** (15–22) take out about 13–20 pw: video and multi-vehicle move to later releases; spoken
  alerts, HIL, legacy flashing, thumbnails, third-party service clients and the extension API are dropped; the OSD
  editor is added.

**Parity release (all vehicle types, one vehicle at a time): ~140–230 pw.** Later releases (video, multi-vehicle, Lua
scripting): ~12–22 pw more.

**A. Platform (5–7)**

| Work | pw |
|---|---|
| electron-builder installers, auto-update (Windows, Linux), six targets; signing later (decision 28) | 2–3 |
| Native modules (`serialport`, `better-sqlite3`) prebuilt per target and Electron version | 2–3 |
| BLE | 1 |

**B. Backend, `node` and `pure` packages (47–78)**

| Work | pw |
|---|---|
| Translate pikoc-mavlink and Drone Configurator's backend to TypeScript (`mavlink`, `vehicle` operations, `sim`, tiles, storage) | 3–6 |
| Transports: serial, UDP, TCP, NTRIP, WebSocket, BLE; auto-connect and baud probing | 2–3 |
| Vehicle session gaps: routing and forwarding, fence/rally, camera/gimbal; the session model per vehicle, so several vehicles can come later | 3–6 |
| Vehicle state model (ported from MP's `CurrentState`: ~600 fields, derived values) | 3–5 |
| Telemetry: coalescing for the reactive path, the frame buffer for the frame path | 1–2 |
| Logs: DataFlash/BIN, tlog, ULog; KML and MATLAB export; log analysis | 5–7 |
| Graph expressions for the log browser: our own safe expression language with helpers (decision 15) | 1–3 |
| Geo: projections, geoid, terrain, polygons and clipping, splines | 5–7 |
| Survey/grid tools (ported from MP); DXF/KML/SHP import | 4–7 |
| GPS injection: RTCM3, u-blox, Septentrio, NTRIP, moving base | 3–5 |
| DroneCAN: MP's DSDL generator retargeted to TypeScript, nodes, params, firmware update, file server, SLCAN | 6–9 |
| Firmware: manifest, download, bootloader upload (PX4 protocol, BSD-3), CubeID/secure boot. No AVR/APM2 | 3–5 |
| SITL download and launch per OS (no HIL, no swarm) | 2–3 |
| Other services: ADS-B, CoT, NMEA out, HTTP/KML server, mDNS, follow-me, antenna tracker, SiK radio, Remote ID | 5–8 |
| Settings and storage | 1–2 |

**C. User interface, `dom` packages and `apps/ui` (60–97)**

| Work | pw |
|---|---|
| `packages/design` and `apps/gallery` from Drone Configurator: tokens, fonts, 31 components, safety patterns, frame, command palette, dockview theme; contrast test and screenshot suite | 2–4 |
| Command layer: arguments and argument-bound bindings, the catalogue (several hundred commands with preconditions and weights), `CommandButton`, the lint rules, the invoke trace, `.ask` dialogs generated from argument schemas, Settings › Keyboard shortcuts with conflicts and scopes. Drone Configurator has the registry, palette and keymap | 2–4 |
| App shell: routes in MP's order, docking, floating windows, resizable remembered panes | 3–5 |
| `ui-map`: Drone Configurator's engine plus mission editing, fence, rally, ADS-B, survey polygons, KML overlays, offline prefetch, providers | 6–9 |
| `ui-instruments`: HUD to MP's elements (with room for a video layer later); gauges, HSI | 3–4 |
| `ui-charts`: live graphs and the log browser | 4–6 |
| `tools/mp-extract` (screen specs from MP) and `ui-forms` (`ParamForm`) | 3–5 |
| Flight Data: Quick, Actions, Gauges, Status, Servo, Messages, tlog playback, DataFlash logs, payload | 4–7 |
| Flight Planner: waypoint grid per `MAV_CMD`, map editing, fence/rally, terrain frames, elevation profile, import/export, polygon and survey tools | 7–11 |
| Setup/Config, ~20 parameter pages as descriptors | 2–4 |
| Setup/Config, the other ~45 pages, calibration flows included | 15–24 |
| OSD editor for the AT7456E: ArduPilot's OSD screens laid out by drag and drop on a PAL/NTSC preview, with font choice (decision 17) | 1–2 |
| Tools: MAVLink inspector, FTP browser, DroneCAN UI, raw sensors, FFT, 3D view, preflight checklist, connection stats, EKF/vibration, gimbal control, log download | 7–10 |
| Accessibility pass: keyboard reach, focus, labels | 1–2 |

**D. Verification and release (11–17)**

| Work | pw |
|---|---|
| CI on three OSes: Playwright on Electron against the simulator, SITL harness and suites, the dependency rules | 4–6 |
| Hardware validation: flight controllers, radios, CAN, RTK, gimbals, OSD | 5–8 |
| Release process: six packages smoke-tested, update channel | 1–2 |
| Licences: per-package licence check, dependency allow-lists, third-party notices, attribution, legal review | 1 |

**Total**

| | pw |
|---|---|
| A. Platform | 5–7 |
| B. Backend | 47–78 |
| C. User interface | 60–97 |
| D. Verification and release | 11–17 |
| Subtotal | 123–199 |
| Stabilisation (15 %) | 18–30 |
| **Total, parity release** | **~140–230 (about 2.8–4.5 person-years)** |

**Calendar:** at Drone Configurator's pace (one AI-assisted maintainer, the same frontend stack) roughly **5–8 months**
to the parity release. The **first usable release is Copter only** (decision 20) and comes roughly a third earlier,
at about **3.5–5.5 months**; Plane, Rover, Sub, Heli and Tracker follow. That's an extrapolation from 30 days of one
project, not a measurement. The tail (hardware validation, the last setup pages) is where it slips.

**Later releases (after parity)**

| Work | pw |
|---|---|
| Video under the HUD: GStreamer/FFmpeg in the backend, WebCodecs in the HUD, recording (decision 16) | 4–7, plus 0–1 in the HUD |
| Several vehicles at once: vehicle switcher, per-vehicle map markers, swarm tools and SITL swarm (decision 21) | 4–7 |
| Lua scripting of the application (decision 22) | 3–5 |
| Stabilisation (15 %) | 2–3 |
| **Total** | **~12–22** |

Lua scripting: scripts run in a sandboxed process with an MIT-licensed Lua engine (for example wasmoon, Lua compiled to
WebAssembly), and their API is the command layer: they `invoke` commands and read the same state the UI reads, so
whatever a user can do, a script can do, and nothing more. A script manager (list, run, stop, output) and an editor
come with it. ArduPilot's own onboard Lua scripts are a separate thing (files uploaded to the vehicle, covered by the
FTP browser).

### Scope decisions (formerly open)

None at the moment. Decided on 2026-12-06: licences (decision 11), then decisions 15–22 below, which
answered the rest of the list.

| # | Decision | Effect |
|---|---|---|
| 15 | **Custom graph expressions:** built (our own safe expression language) | 1–3 pw, kept |
| 16 | **Video in the HUD:** a later release; the HUD leaves room for it | 4–7 pw moved out |
| 17 | **Legacy hardware:** AVR/APM2 flashing and tlog thumbnails dropped. The MinimOSD configurator is replaced by an **OSD editor for the AT7456E**, the analog OSD chip on current flight controllers (ArduPilot's onboard OSD). Analog only, no HD (MSP DisplayPort) | −1 pw, +1–2 pw |
| 18 | **Dropped:** spoken alerts (built after all, in 0.6.0), X-Plane/RealFlight HIL, Dowding and Dronelogbook clients, MAVFTP as a drive (the in-app FTP browser stays) | about −3 to −5 pw |
| 19 | **Testing-screen tools:** the triage in `ELECTRON-UI.md` accepted | no change |
| 20 | **Copter first:** the first usable release supports Copter; the other vehicle types follow, up to parity | total unchanged, first release ~⅓ earlier |
| 21 | **Multi-vehicle:** a later release. The UI handles one vehicle; the backend's session model is per vehicle | 4–7 pw moved out |
| 22 | **No extension API.** MP's C# plugins have no counterpart. A later release adds **Lua scripting of the application**, built on the command layer | −1 to −2 pw now, 3–5 later |

## What is actually in the repository

About 1.21 M lines of C#, but most of it is vendored or generated:

| Part | Lines (non-designer + designer) | Rewrite? |
|---|---|---|
| Main app (`GCSViews`, `Controls`, `Log`, `Plugins`, `Utilities`, `Swarm`, `Radio`, `SikRadio`, `Grid`, `Joystick`, `MainV2`, …) | ~115 k + 63 k designer | **Yes**: this is the app |
| First-party ExtLibs: `ArduPilot` (MAVLinkInterface 7 k, CurrentState 5 k, MAVFtp 2.5 k), `Utilities` 45 k, `Comms` 8 k, `Controls` 16 k, `Maps` 6 k, `px4uploader`, `Flasher`, `HIL`, `NMEA2000`, `GeoUtility`, … | ~130 k | **Yes**, partly covered already |
| Generated: `Mavlink` (44 k), `DroneCAN` (27 k, from DSDL) | ~71 k | No: pikoc-mavlink has its own generator; DroneCAN needs one |
| Vendored third-party: alglib 252 k, Xamarin 101 k, netDxf 65 k, ZedGraph 52 k, ObjectListView 42 k, DirectShowLib 38 k, GMap.NET 33 k, SharpZipLib 27 k, SvgNet, SharpKml, ProjNet, … | ~700 k | No: replace with the web platform, the Pikoc stdlib, or a small port of what's actually used |
| `MissionPlannerTests` | 4.8 k | Light. The new tests are written from scratch |

The part that has to be rewritten is roughly **250 k lines of logic plus ~150 WinForms screens and controls** (65 of them in
`GCSViews/ConfigurationView`). `FlightPlanner.cs` (8.9 k) and `FlightData.cs` (6.9 k) are the two largest files.

External dependencies that first-party code calls (number of files that use each):
WinForms 680, DroneCAN 410, GMap 209, SharpKml 160, netDxf 105, ProjNet 55, DirectShow 49, SkiaSharp 47, Clipper 30,
OpenTK 25, GDAL 20, GStreamer 17, alglib 16, ZedGraph 14, IronPython 12, SQLite 7, System.Speech 4.

## The Electron route

Library notes are from general knowledge, except where marked as checked in the workspace.

### The shape

- **Main process:** a thin shell (windows, menus, dialogs, updater).
- **Backend:** in a `utilityProcess` or worker threads, so MAVLink I/O never blocks windows.
- **Renderer:** the UI, with `contextIsolation` on and no Node in the renderer. A typed IPC bridge connects it to the
  backend.

### What already exists

**In the workspace (checked):**
- **Drone Configurator's frontend:** ~65 k lines of Vue/TypeScript source (UI kit, raster map engine and tile cache,
  HUD, connect, parameters, part of plan/setup/tune/logs). It runs in Electron as it is. It's copied in once (MIT
  into MIT or GPL-3.0 packages); after that Flight Deck is independent of it.
- **pikoc-mavlink and Drone Configurator's backend** (~28 k lines without tests) are in Pikoc, which has TypeScript
  syntax. Translating them to TypeScript is close to mechanical: the operations layer (params list/FTP, missions, FTP,
  log download, calibrations, RC override, signing, tlog) and the simulated autopilot come with it. pikoc-mavlink was
  built against node-mavlink 2.3.0 as its interop oracle.

**In the Node/web ecosystem:**

| MP uses | Electron | Notes |
|---|---|---|
| MAVLink | The TypeScript translation of pikoc-mavlink (decided) | node-mavlink stays a test oracle |
| Serial | `serialport` | Native module: rebuilt per Electron version and per target |
| Joystick | **The Gamepad API in Chromium** | Free on all three OSes |
| Video | FFmpeg or GStreamer in the backend, decoded with **WebCodecs** (hardware H.264/H.265) or relayed as WebRTC | Chromium can't open RTSP itself |
| BLE | Web Bluetooth (Electron needs a device-picker handler) or `noble` | |
| Maps | Drone Configurator's own engine (decided); MapLibre GL optional | |
| Charts | uPlot (millions of points, for logs), ECharts | |
| Geo | proj4js, turf, geotiff.js, shpjs, togeojson (KML), dxf-parser, Clipper2 as WebAssembly | |
| Logs and analysis | ArduPilot's own JavaScript tools: UAVLogViewer (DataFlash/tlog/ULog parsing) and WebTools (filter review, PID review, MAGFit, …) | GPL-3.0 like MP. Check each tool's licence |
| SQLite tile cache | `better-sqlite3` | Native module |
| DroneCAN | Retarget MP's DSDL generator to emit TypeScript | |

### What is hard

- **Threads.** MP's shared-state threading becomes an event loop plus workers. JavaScript
  numbers also need care in protocol code (64-bit values as `BigInt`, 32-bit bitwise operators). Translated code from
  pikoc-mavlink has already solved both.
- **Native modules** (`serialport`, `better-sqlite3`, FFmpeg) need prebuilt binaries for six targets × each Electron
  version. Windows arm64 prebuilds sometimes lag.
- **The upgrade treadmill.** Electron releases every 8 weeks and supports only the latest three majors, so plan a
  standing upgrade task.
- **Weight.** ~150–250 MB installed, a few hundred MB of memory. Weak on low-end ARM field laptops.

## Scope decision: Python scripting is not ported

Decided 2026-12-06. (Lua scripting of the application comes in a later release instead, decision 22.)

### What MP has (checked)

- **The Flight Data "Scripts" tab:** runs a `.py` file through IronPython (`Script.cs`, 219 lines;
  `FlightData.cs` → `new Script(...)`, `runScript`). Scripts get `cs` (the vehicle state), `MAV` (the MAVLink
  interface) and `Script` helpers (`ChangeParam`, `SendRC`, `WaitFor`, `Sleep`, …). MP ships 19 example scripts in
  `Scripts/`.
- **The log browser's graph expressions:** `LogBrowse.cs` (`TestPython`) evaluates user expressions over a log with
  IronPython and `from mavextra import *` (MAVExplorer's helper functions; `mavextra.py` is 1,401 lines). This is Python
  too, but it's a log-analysis feature rather than scripting.
- Other `Microsoft.Scripting` references (`MAVLinkInspector`, `SerialOutputPass`, …) only use its utility extension
  methods. They don't run Python.
- Not affected: ArduPilot's **onboard Lua** scripts. Uploading them over MAVFTP stays in scope.

### What the decision removes

The scripting host, the API binding onto the vehicle, the Scripts tab, the example scripts, a sandbox and security
review, and **the Python runtime in the package** (Pyodide, ~10+ MB). The log browser's graph expressions are kept,
with our own evaluator (decision 15).

### Graph expressions

Without Python, the log browser gets its own evaluator: a small, safe expression language (arithmetic, fields,
functions) plus the commonly used `mavextra` helpers, **1–3 pw** (decision 15).

### What to tell MP users who script

Their scripts don't carry over. The supported route is **outside the app**: the ground station forwards MAVLink (a UDP
output, already in scope as "Forward MAVLink to other programs"), and users script with pymavlink, MAVProxy modules or
MAVSDK against that. It's more robust than in-process scripting. Document it
with ports of the most useful example scripts (takeoff, RC override, parameter changes).
