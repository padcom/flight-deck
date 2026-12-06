# Estimate: rewriting Mission Planner

Date: 2026-12-06. Source analysed: `ardupilot/MissionPlanner` at `adbcb309d` (2026-12-03).
Target: Windows, Linux and macOS, each on x64 and arm64 (six targets).

This document started as an estimate for a Pikoc rewrite and grew into a comparison of options. **The current plan and
estimate come first.** The analysis behind them, option by option and in the order it was written, follows from "What
is actually in the repository" on.

## The current plan (2026-12-06)

### Decisions so far

| # | Decision | Where it's worked out |
|---|---|---|
| 1 | The rewrite lives in this repository, `mission-planner` | |
| 2 | **Electron + TypeScript** end to end. The direction is chosen ("leaning"); the alternatives are kept below for reference | "Alternative: Electron" |
| 3 | **Vue 3 + Vite**, starting from Drone Configurator's frontend | `ELECTRON-UI.md` |
| 4 | A **pnpm monorepo**: thin apps, packages with a declared environment (`pure`/`node`/`dom`), the UI never talks MAVLink | `MONOREPO.md` |
| 5 | **Drone Configurator's look and feel**, copied in once, as its own package in the monorepo (`packages/design`, used only as a `workspace:` dependency, never published), with `apps/gallery` as the style guide. Flight Deck is a separate application; nothing is shared with Drone Configurator afterwards | `MONOREPO.md` |
| 6 | Screens keep **MP's organisation** (screens, tabs, groups, fields, actions, wording), not its pixels or look | `ELECTRON-UI.md` |
| 7 | **No Python scripting** (the Scripts tab and its API aren't ported) | "Scope decision: Python scripting" |
| 8 | **One theme:** Drone Configurator's dark theme. No light or high-contrast theme | `MONOREPO.md` |
| 9 | **English only:** no translations, no RTL. Strings still go through one `en` vue-i18n catalog | `MONOREPO.md` |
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
| 18 | **Dropped:** spoken alerts, X-Plane/RealFlight HIL, Dowding and Dronelogbook clients, MAVFTP as a drive (the in-app FTP browser stays) | about −3 to −5 pw |
| 19 | **Testing-screen tools:** the triage in `ELECTRON-UI.md` accepted | no change |
| 20 | **Copter first:** the first usable release supports Copter; the other vehicle types follow, up to parity | total unchanged, first release ~⅓ earlier |
| 21 | **Multi-vehicle:** a later release. The UI handles one vehicle; the backend's session model is per vehicle | 4–7 pw moved out |
| 22 | **No extension API.** MP's C# plugins have no counterpart. A later release adds **Lua scripting of the application**, built on the command layer | −1 to −2 pw now, 3–5 later |

## The original Pikoc estimate

The first estimate, for Pikoc + pikoc-desktop. Kept for comparison; the decisions above replace it.

| | Person-weeks (senior dev, tests included) |
|---|---|
| A. Platform prerequisites (pikoc-desktop, devices, video) | 31–48 |
| B. Backend in Pikoc (protocols, state, logs, geo, tools) | 80–124 |
| C. User interface (TypeScript in Pikoc Desktop's CEF host) | 78–118 |
| D. Cross-platform CI, hardware validation, packaging | 14–23 |
| Stabilisation (15 %) | 30–47 |
| **Total, full parity** | **~235–360 (4.5–7 person-years)** |
| Total with the suggested scope cuts (below) | ~200–310 |

At Drone Configurator's pace that was roughly 8–14 months, most of it in the long tail: hardware validation, the five
platforms that aren't Linux arm64, and the many small setup screens.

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

## What already exists in the Pikoc ecosystem

| Piece | State | Effect on this estimate |
|---|---|---|
| **pikoc** 0.15.3 | AOT native on all six targets, C interop, async, WasmGC, LSP | Usable. Budget time for compiler/stdlib bugs found along the way (Drone Configurator found several) |
| **pikoc-mavlink** (~90 k lines) | MAVLink 1/2, all dialects, signing, params (list/FTP), mission, FTP, log download, DataFlash, tlog record/play, calibrations, RC override, serial control, router, simulated autopilot | Covers maybe 60 % of `MAVLinkInterface` + `MAVFtp`. Missing: multi-vehicle/multi-link session handling at MP's level, camera/gimbal protocols, fence/rally edge cases |
| **pikoc-serialport** | Linux, macOS, Windows | Done |
| **pikoc-gamepad** | Linux only | macOS and Windows backends missing |
| **pikoc-desktop** | Works on **linux-arm64 only**; portable bundles; no AppImage/installers | The biggest platform blocker: five targets, installers, signing, notarisation, updater |
| **pikoc-cbor**, **pikoc-commander**, **pikoc-linux-sysfs** | Done | Small help |
| **Drone Configurator** (47 k Pikoc + 138 k TS/Vue, MIT) | Copter only. Connect, telemetry, HUD, raster map engine with a tile cache, parameters with metadata, part of plan/setup/tune/logs. Parity matrix as of 2026-11-22: 8 done, ~110 partial, ~95 not done | Can be reused (MIT goes into GPL), **but read the clean-room note below** |

"Rewrite in Pikoc" in practice means a **Pikoc backend and a TypeScript UI** in Pikoc Desktop's CEF host. Pikoc has no
native GUI toolkit. Roughly half the effort (section C) is TypeScript, not Pikoc.

## A. Platform prerequisites (31–48 pw)

These are outside this repository, but Mission Planner can't ship on six targets without them.

| Work | pw | Notes |
|---|---|---|
| pikoc-desktop on macOS x64/arm64, Windows x64/arm64, Linux x64; installers (MSI/MSIX, dmg + notarisation, AppImage/deb), auto-update | 10–14 | Only linux-arm64 works today. Windows arm64 CEF builds and macOS x64 CI runners are the awkward ones |
| pikoc-gamepad: Windows (XInput/RawInput) and macOS (IOKit HID) | 4–6 | Joystick control is a core MP feature |
| Video: RTSP/UDP H.264/H.265 into the HUD (MP uses GStreamer + DirectShow) | 6–10 | GStreamer or FFmpeg through C interop, frames handed to the page. Recording too |
| BLE, WinUSB/DFU (bootloaders), drop Dokan (MAVFTP as a drive) | 4–6 | BLE is a separate API on each OS |
| Text-to-speech on each OS | 1–2 | Or Web Speech in CEF where it works (not reliably on Linux) |
| Compiler/stdlib fixes found along the way | 6–10 | Contingency, based on Drone Configurator's history |

## B. Backend in Pikoc (80–124 pw)

| Work | pw | MP source |
|---|---|---|
| Transports: serial, TCP/UDP (client and server), NTRIP, WebSocket, BLE wrapper, auto-connect and baud probing | 3–4 | `ExtLibs/Comms`, `AutoConnect.cs` |
| Vehicle session: several vehicles and links, routing, forwarding, mission/fence/rally, FTP, camera and gimbal protocols | 8–12 | `MAVLinkInterface.cs`, `MAVFtp.cs`, `CameraProtocol.cs`, `Gimbal*` |
| Vehicle state: ~600 telemetry fields, derived values, units | 4–6 | `CurrentState.cs` |
| Logs: DataFlash/BIN, tlog, ULog, KML/KMZ and MATLAB export, log scripting, LogAnalyzer | 8–12 | `Log/`, `DFLog*`, `BinaryLog`, `ULog`, `MatLab` |
| Geo and maths: projections/UTM (ProjNet), geoid, SRTM/DEM terrain, GeoTIFF (replaces GDAL), polygon clipping (Clipper), splines, compass fit (the alglib parts used), FFT | 8–12 | `ExtLibs/Utilities` |
| Survey/grid tools, camera footprints, corridor; DXF/KML/SHP import | 6–9 | `Grid`, `Gridv2`, `SimpleGrid`, netDxf, SharpKml |
| GPS injection: RTCM3, u-blox and Septentrio config, NTRIP client, moving base | 4–6 | `rtcm3.cs`, `ubx_m8p.cs`, `ConfigSerialInjectGPS` |
| DroneCAN: a DSDL→Pikoc generator, nodes, params, firmware update, file server, SLCAN | 8–12 | `ExtLibs/DroneCAN`, `ConfigDroneCAN` |
| Firmware: manifest, download, PX4/ArduPilot bootloader upload, CubeID/secure boot | 5–8 | `px4uploader`, `APFirmware`, `ConfigFirmware*` |
| SITL download/launch per OS, swarm | 4–7 | `GCSViews/SITL.cs`, `Swarm/` |
| ADS-B, CoT, NMEA out, HTTP/MJPEG/KML server, mDNS, follow-me, antenna tracker, SiK radio, Remote ID | 8–12 | various |
| Settings, translations (1,260 `.resx` → JSON, ~17 languages), plugin model | 4–6 | `Settings.cs`, `L10N.cs`, `Plugin/` |

Plugins (`Plugins/`, 10 k lines) are C# assemblies loaded at run time. Pikoc is AOT, so plugins become build-time
modules or out-of-process programs over IPC. That needs a design decision. IronPython scripting has no equivalent (see
the decisions below).

## C. User interface (78–118 pw)

| Work | pw | Notes |
|---|---|---|
| UI kit, shell, dialogs, themes | 4–6 | 1–2 if Drone Configurator's kit is reused |
| Map: ~40 tile providers, cache, offline prefetch, overlays, editable markers and polygons, KML/elevation layers | 8–12 | GMap.NET replacement. Drone Configurator's raster engine is a head start |
| HUD (attitude, all elements, video underlay) | 4–6 | Canvas/WebGL |
| Flight Data screen: quick view, actions, gauges, status table, tlog playback, messages, servo/payload tabs | 8–12 | |
| Flight Planner: waypoint grid with every MAV_CMD, map editing, fence/rally, terrain frames, elevation profile, import/export, polygon tools | 10–14 | the largest screen |
| Initial Setup and Config/Tuning: 65 panels (calibrations, frame, modes, failsafe, battery, mount, OSD, serial, CAN, FFT, PIDs for Copter/Plane/Rover/Heli, friendly and raw params) | 26–40 | ~2–4 days each, more for the calibration wizards |
| Tools: MAVLink inspector, FTP browser, DroneCAN UI, raw sensors, FFT, log browser with graphs (ZedGraph → a web chart library), 3D view (OpenTK → WebGL), preflight checklist, connection stats, EKF/vibration, gimbal video control | 18–26 | |

## D. Cross-cutting (14–23 pw)

| Work | pw |
|---|---|
| CI on six targets, SITL end-to-end on all three OSes | 6–10 |
| Hardware validation: radios, flight controllers, CAN, RTK, gimbals. MP holds a decade of device quirks | 6–10 |
| App-level packaging and release | 2–3 |

## Suggested scope cuts (~30–50 pw)

Not worth porting for a desktop-only rewrite: Xamarin/Android (101 k lines), IronPython scripting (or later), DirectShow
and AviFile capture, Dokan, X-Plane/RealFlight HIL, legacy APM2/Arduino flashing, MinimOSD configurator, Dowding and
Dronelogbook clients, ResEdit, the theme editor, tlog thumbnail shell extension.

## Risks

- **Pikoc Desktop maturity** is the critical path. Nothing UI-related ships on Windows or macOS until it does.
- **Video** has no Pikoc story yet. It's native code on every OS.
- **The long tail.** MP's value is a decade of handling odd boards, firmware versions and radios. That isn't in the
  code's line count, and it only comes back through hardware testing and user reports.
- **Windows arm64 / macOS x64 CI**: the hosted runners are scarce, and CEF on Windows arm64 needs checking early.
- **Performance**: telemetry at 50+ Hz across several vehicles through CBOR IPC into the page. pikoc-desktop's IPC
  benchmark covers one vehicle; several vehicles and a map with long trails need their own budget tests.

## Decisions that change the estimate

1. **Licence and the clean-room rule.** Mission Planner is GPL-3.0. A rewrite that reads or translates its code is a
   derived work, so this repository has to be **GPL-3.0**. MIT code (Drone Configurator, pikoc-mavlink, …) can be used
   here, but **nothing written here may go back** into those MIT projects. Drone Configurator's parity rules say anyone who
   reads MP's source to "see how it does it" breaks its clean room. If the same people (or AI sessions) work on both, that
   claim no longer holds. Decide whether `mission-planner` is a **port** (GPL, MP is a source, faster) or a **clean-room
   reimplementation** (stays with Drone Configurator's rules, slower, and then it's the same project as Drone Configurator).
2. **Reuse Drone Configurator or start fresh?** Reusing its kit, map engine, tile service, connection and parameter screens
   saves roughly 20–30 pw. That's legal (MIT into GPL), but it ties the two projects together.
3. **UI language.** TypeScript in CEF (the estimate above), or Pikoc compiled to WasmGC for the UI as well. The second is
   "all Pikoc", but WasmGC is opt-in and 1.3–1.7× slower, and JS interop is incomplete. Add 20–40 % to section C.
4. **Vehicle types and scope.** Copter-only first, then Plane, Rover, Sub and Heli, cuts the first release by a third. Full
   parity versus the "what users actually use" subset is the biggest lever of all.

## Alternative: a native UI instead of Pikoc Desktop

Added 2026-12-06 after the question "what if it were a native application?".

### What Pikoc can reach natively

- **C only.** `import * as x from "c:header.h"` generates bindings from a C header, with callbacks, `@pod` structs and
  exports to C (spec §12). **C++ is out of scope** (decision 157: `extern "C"` shims), and there is no Objective-C or COM
  interop. So Qt, AppKit, WinUI and Win32 COM APIs need a C shim. SDL, GLFW, GTK, cimgui and FFmpeg don't.
- **The event loop is Pikoc's own** (epoll/kqueue/IOCP, implicit as in Node). A GUI loop that blocks (`SDL_WaitEvent`,
  `gtk_main`, `NSApp run`) starves the MAVLink I/O. The SDL2 example gets away with it only because it does no I/O. A
  native UI has to pump the GUI from a Pikoc timer (`SDL_PollEvent` every frame, slower when idle), or Pikoc needs a
  foreign-loop hook (wake on an X11/Wayland fd, `MsgWaitForMultipleObjects`, a CFRunLoop source). The hook is an upstream
  change, roughly 2–4 pw.
- **GUI on the main thread** (macOS requires it) is unproven. The SDL2 example was checked by hand on Linux arm64 only.

### The realistic native options

| Option | How | For | Against |
|---|---|---|---|
| **Dear ImGui + ImPlot over SDL3** (recommended if native) | `cimgui`/`cimplot` (generated C APIs) and SDL3 + its GPU/renderer backend, built as static libraries for six targets | All Pikoc, one process; ImPlot fits telemetry and log graphs; video frames go straight into a texture; low latency; small footprint; good on weak ARM laptops | Tool-like look; no accessibility; no RTL shaping (MP ships Arabic) without HarfBuzz/FriBidi; IME weak; UI tests have to be built (ImGui's test engine is C++ and separately licensed) |
| GTK4 (+ libshumate for maps) | C API directly | Real widgets, a map widget | GLib loop vs Pikoc loop; looks foreign on macOS/Windows; Windows arm64 and macOS packaging is heavy |
| Qt/QML through a C shim (e.g. DOtherSide) | QGroundControl's stack | Proven for a GCS: map, video, all six targets | The UI is QML/JavaScript plus a C++ shim, so it's no more "Pikoc" than Pikoc Desktop |
| Own widget toolkit (SDL3 + Skia/ThorVG + HarfBuzz/FreeType) | Written in Pikoc | Full control | +40–80 pw before the first Mission Planner screen. Not recommended |
| libui-ng | Native widgets through C | Native look | Too limited: no map, no rich grids, no custom drawing to speak of |

### Effort with Dear ImGui (person-weeks), against the Pikoc Desktop baseline

| Area | Pikoc Desktop | Native (ImGui) | Why |
|---|---|---|---|
| Desktop platform: pikoc-desktop on five more targets vs SDL3/cimgui/cimplot builds, loop integration, DPI, fonts, clipboard, file dialogs | 10–14 | 8–12 | No CEF, but the platform layer is now ours |
| Packaging and installers | in the above | 3–5 | Simpler and smaller (~20–40 MB instead of ~200 MB with Chromium) |
| Video into the HUD | 6–10 | 4–7 | Decoded frames go to a texture; no frames through IPC |
| IPC contract and TS types for every feature | ~6–10 (spread over B/C) | 0 | One process, one language |
| UI kit / shell / docking / theme | 4–6 (1–2 with Drone Configurator) | 4–6 | |
| Map (tiles, cache, overlays, editing) | 8–12 (head start from Drone Configurator) | 10–14 | Own tile renderer and hit-testing; no web map libraries |
| HUD | 4–6 | 3–5 | Draw lists are a natural fit |
| Flight Data, Flight Planner, Setup/Config, tools | 62–92 | 58–86 | ImPlot saves work on graphs and log browsing; grids and forms are about the same |
| Text: RTL and complex scripts (Arabic), CJK atlases | ~0 (Chromium) | 3–5, or drop Arabic | |
| UI test harness | ~0 (Playwright) | 3–5 | |
| Reuse of Drone Configurator's UI | −20–30 | not possible | It's Vue/TypeScript |

**Net: about the same total, 230–350 pw.** Going native doesn't make the job smaller. It moves the work around: the
CEF/IPC plumbing and Chromium go away, and the toolkit work, text handling and test harness arrive instead. It also
loses the Drone Configurator head start.

### When native is the better choice

- The application must be **all Pikoc** (one language, one process, no TypeScript).
- **Field hardware matters.** Low-end ARM laptops, small tablets and a Raspberry Pi-class companion screen run an
  ImGui app well and Chromium poorly.
- **Video and HUD latency matter** (FPV-style flying from the ground station).

### When Pikoc Desktop is the better choice

- Drone Configurator's UI is to be reused, or the two projects are to share a UI kit.
- Accessibility, full i18n (RTL) and a conventional desktop look are requirements.
- Pikoc Desktop's own cross-platform work is going to happen anyway. Then Mission Planner gets it for free, and the
  10–14 pw in section A is not really this project's cost.

### Risks specific to native

- **More unsafe FFI** (pointers, callbacks, C-owned memory) at the hottest part of the program. Every compiler or runtime
  bug there is a crash, not an exception.
- **macOS main-thread and live-resize behaviour** (the window blocks in a nested run loop while resizing). SDL3 has an
  event-watch callback for this, but it hasn't been tried from Pikoc.
- **Six native build matrices for cimgui/cimplot/SDL3/FFmpeg** instead of one CEF host per target. Pikoc's embedded
  clang may build the C parts. The C++ parts (ImGui itself) need a C++ toolchain per target.

## Alternative: Java on the NetBeans Platform or Eclipse RCP

Added 2026-12-06 after the question "what if we went with Java and the NetBeans or Eclipse platform?". This section
is from general knowledge of the Java ecosystem. Unlike the Pikoc sections, nothing here was checked against code in
this workspace. Confirm the library versions and their arm64 support before deciding.

### Why it is cheaper

- **C# to Java is close to a mechanical translation.** Same kind of classes, generics, exceptions and threads. MP's code
  is heavily multithreaded with shared state (`MainV2.comPort`, `CurrentState` read by the UI thread), and Java's
  threads map one to one. Pikoc's workers share nothing, so the Pikoc port has to redesign that, and the TypeScript UI
  rewrites it again. What needs care: unsigned types (Java has none, which matters in protocol code), `ref`/`out`,
  events/delegates (to listeners), properties, LINQ (to streams), operator overloading (`Vector3`,
  `PointLatLngAlt`) and `async` (virtual threads, Java 21+).
- **WinForms to Swing is also close.** Both are retained-mode component trees built in code. The ~150 `*.Designer.cs`
  files (`InitializeComponent`) could be converted by a tool into Swing code (absolute layout or MigLayout first, tidy
  later). That's the biggest single saving.
- **The platform gives a lot for free.** The NetBeans Platform has docking windows, a module system (a real plugin
  model for MP's `Plugins/`), actions and key bindings, an options dialog, property sheets (a good fit for parameters),
  wizards (Initial Setup), an output window and an update centre. Eclipse RCP has the equivalents.
- **No language or platform risk.** No compiler contingency and no pikoc-desktop port. The JDK, jlink and jpackage run
  on all six targets (check that the chosen JDK distribution ships Windows arm64).

### The library map

| MP uses | Java replacement | Notes |
|---|---|---|
| MAVLink (generated) | `mavgen` Java output, or dronefleet/mavlink | Messages only: params, missions, FTP and logs are ported from MP |
| Serial | jSerialComm | All three OSes, x64 and arm64 |
| GMap.NET | JXMapViewer2 (2D tiles, Swing) or NASA WorldWind Java (3D globe with terrain) | |
| ZedGraph | JFreeChart | Similar model |
| OpenTK / SkiaSharp | Java2D for the HUD; LWJGL for 3D (JOGL is barely maintained) | |
| ProjNet, GDAL (GeoTIFF), SharpKml, shapefiles, Clipper | GeoTools, Proj4J, JTS | One mature stack instead of five libraries |
| netDxf | Port the subset MP uses | Java DXF libraries are old |
| GStreamer / DirectShow video | gst1-java-core, vlcj or JavaCV (FFmpeg) | Native libraries per target; **Windows arm64 is the weak spot** |
| Joystick | LWJGL (GLFW gamepad) or Jamepad (SDL) | LWJGL ships natives for all six targets |
| IronPython 2.7 scripting | Jython 2.7 (the same Python dialect, so MP scripts port with API changes) or GraalPy (Python 3) | Better than any Pikoc option |
| DroneCAN | Retarget MP's DSDL generator (`canard_dsdlc`) to emit Java | |
| System.Speech | OS TTS through a process or a small JNI layer | |
| BLE | No good cross-platform Java library | Drop, or JNI per OS |

### NetBeans Platform or Eclipse RCP?

**NetBeans Platform, with FlatLaf for a modern look.** The reasons:

1. **Licence.** Apache NetBeans is Apache-2.0, which is compatible with GPL-3.0. The Eclipse Platform is EPL-2.0, which
   the FSF considers **incompatible with the GPL** unless a project lists the GPL as a secondary licence (the Eclipse
   Platform doesn't). Shipping a GPL-3.0 port of MP on Eclipse RCP is a licensing problem. Get legal advice before
   choosing it.
2. **The ecosystem is Swing/AWT.** JXMapViewer2, WorldWind, JFreeChart and vlcj are all Swing/AWT. In SWT they need the
   SWT_AWT bridge, which is fragile, especially on macOS.
3. **Swing has RTL (Arabic) and an accessibility bridge built in.** SWT has native widgets, but GTK on Linux is the
   least polished of its three ports.

Eclipse RCP wins only on native widget look and a larger community, and the licence outweighs both here.

### Effort (person-weeks), same scope as the baseline

| Area | Pikoc Desktop | Java + NetBeans | Why |
|---|---|---|---|
| A. Platform prerequisites | 31–48 | 12–20 | No pikoc-desktop port, no compiler contingency. Left: jlink/jpackage installers for six targets, signing and notarisation, video and gamepad natives, BLE |
| B. Backend | 80–124 | 55–85 | C# to Java translation; GeoTools/JTS replace several libraries; the DroneCAN generator is retargeted, not written. Loses pikoc-mavlink's operations layer, which is ported from MP instead |
| C. User interface | 78–118 | 55–85 | Designer-file converter (3–5 pw) plus the platform's docking, options, wizards and property sheets |
| D. CI, hardware validation, packaging | 14–23 | 12–20 | |
| Stabilisation (15 %) | 30–47 | 20–32 | |
| **Total** | **~235–360** | **~155–240 (3–4.5 person-years)** | about a third less |

C# to Java is the kind of translation AI assistance does best. At Drone Configurator's pace, I'd guess 6–10 months for
one maintainer, against 8–14 for Pikoc. That's a rough extrapolation, not a measurement.

### What it costs besides effort

- **It isn't Pikoc.** pikoc-mavlink (~90 k lines), pikoc-serialport, pikoc-gamepad and Drone Configurator's backend
  aren't used. If part of the goal is to prove Pikoc on a real application, this option drops that goal.
- **Footprint.** A jlink'd runtime is ~60–100 MB and the JVM uses a few hundred MB of memory, about the same as
  Chromium and much more than a native ImGui build. Startup is slower.
- **Look.** Swing with FlatLaf looks clean but not native. Fractional HiDPI scaling on Linux is uneven.
- **Native libraries** (video, 3D, BLE) still have to be packaged for six targets. Windows arm64 is the gap there.
- **Smaller UI community.** Fewer people build new NetBeans Platform apps than web or Qt apps.

## Alternative: Rust

Added 2026-12-06 after the question "how about a Rust-based rewrite?". This section is from general knowledge of the
Rust ecosystem; nothing here was checked against code in this workspace. Check the crates' current state and their
arm64 support (Windows arm64 especially) before deciding.

### What is different from the Java option

- **It is a rewrite, not a translation.** MP shares mutable state between threads everywhere (the static
  `MainV2.comPort`, `CurrentState` written by the reader thread and read by the UI, events firing across threads). Rust's
  ownership rules force that into a different shape: a vehicle task that owns the state and sends snapshots or deltas
  over channels, with `Arc<RwLock<…>>` where sharing can't be avoided. That's a better design, but every module has to be
  rethought rather than converted line by line. This is where Rust loses to Java.
- **The native libraries are the best of all the options:**

| MP uses | Rust | Notes |
|---|---|---|
| MAVLink | `mavlink` crate (generated dialects, sync and async) | Messages only: params, missions, FTP and logs are written on top |
| Serial | `serialport` / `tokio-serial` | |
| GStreamer / DirectShow video | `gstreamer-rs` (official bindings) | The strongest video story of any option. GStreamer still has to be bundled per target |
| Joystick | `gilrs` | Windows, macOS, Linux |
| BLE | `btleplug` | Windows, macOS, Linux. The only option here with a real cross-platform BLE library |
| IronPython scripting | `pyo3` (embedded CPython 3) | Real Python 3; MP's 2.7 scripts need porting |
| Speech | `tts` crate (SAPI/WinRT, AVFoundation, speech-dispatcher) | |
| Projections, GeoTIFF, KML, shapefiles, DXF, polygon clipping | `proj`, `gdal`, `kml`, `shapefile`, `dxf`, `geo`/`i_overlay` (or Clipper2 bindings) | `proj` and `gdal` bind the C libraries, which then need packaging |
| SQLite tile cache | `rusqlite` | |
| DroneCAN | Retarget MP's DSDL generator to emit Rust | |

- **Toolchain:** all six targets are supported by rustc, cross-compilation is routine, and a release is one binary per
  target plus the native libraries above. The team already writes Rust (the Pikoc compiler is Rust).

### UI choices in Rust

| Option | For | Against |
|---|---|---|
| **egui/eframe** (+ `egui_dock`, `egui_plot`, `walkers` for slippy maps) | Same shape as the Dear ImGui option, but native Rust; wgpu rendering (DX12, Metal, Vulkan); accessibility through AccessKit; fast to build tool screens | Tool-like look; no RTL/complex text shaping yet (Arabic); maps and the planner's editing are partly our own work |
| **Tauri v2** (Rust backend, the OS's webview) | **Drone Configurator's Vue frontend can be reused**; web map, chart and 3D libraries; RTL and accessibility from the browser | Same IPC split as Pikoc Desktop. The Linux webview (WebKitGTK) is the weak one for WebGL and video. Drone Configurator's Pikoc backend is rewritten in Rust |
| Slint | Declarative, good-looking, embedded-friendly; its GPLv3 licence option fits a GPL port | Few ready components for maps, grids and plots |
| iced, gtk4-rs, cxx-qt | | iced lacks maps and docking; GTK and Qt bring the same packaging and look problems as before |

### Effort (person-weeks), same scope as the baseline

| Area | Pikoc Desktop | Java + NetBeans | Rust + egui | Rust + Tauri (reusing Drone Configurator's UI) |
|---|---|---|---|---|
| A. Platform prerequisites | 31–48 | 12–20 | 10–16 | 10–16 |
| B. Backend | 80–124 | 55–85 | 70–105 | 70–105 |
| C. User interface | 78–118 | 55–85 | 70–105 | 55–85 |
| D. CI, hardware validation, packaging | 14–23 | 12–20 | 12–20 | 12–20 |
| Stabilisation (15 %) | 30–47 | 20–32 | 24–37 | 22–34 |
| **Total** | **~235–360** | **~155–240** | **~185–285** | **~170–260** |

How the Rust rows were reasoned:
- **A is small:** mature toolchain, the native libraries above, no compiler contingency, no pikoc-desktop port.
- **B is larger than Java's** because of the ownership redesign, and smaller than Pikoc's because of the libraries.
- **C with egui** is about the ImGui figure; `walkers` and `egui_plot` are a head start, and RTL is left out.
- **C with Tauri** keeps the web UI, minus Drone Configurator's head start.

At Drone Configurator's pace, I'd guess **7–12 months** for one AI-assisted maintainer. That's a rough extrapolation,
not a measurement.

### Rust compared with the others

- **Against Java:** Rust costs 10–20 % more and gives a much smaller, faster program (tens of MB, no JVM), better video,
  BLE and Python, and the same footprint as the native Pikoc option without Pikoc's maturity risk. Java translates
  faster and has the richer desktop UI framework.
- **Against Pikoc:** Rust is cheaper and lower-risk on every row. It loses pikoc-mavlink, pikoc-serialport and
  pikoc-gamepad, and the point of proving Pikoc.
- **Licences** are no obstacle: the crates above are MIT/Apache-2.0 (GPL-compatible), `gdal`/`proj` bind MIT C libraries,
  GStreamer is LGPL, and Slint has a GPLv3 option.

## Alternative: Go with a Fyne or Gio UI

Added 2026-12-06 after the question "how about Go with a Fyne or Gio based UI?". This section is from general knowledge
of the Go ecosystem; nothing here was checked against code in this workspace. Check the libraries' current state and
their Windows arm64 support before deciding.

### The language

- **C# to Go sits between Java and Rust.** Goroutines with shared memory and mutexes fit MP's threaded design almost as
  well as Java does, and there's no ownership redesign. But Go has no classes or inheritance (MP's controls and the
  MAVLink interface use it), no exceptions (every `throw`/`catch` becomes error returns), and no events (they become
  callbacks or channels). So it's a careful translation, not a mechanical one.
- **cgo is the platform cost.** Fyne needs cgo on every OS (GLFW/OpenGL), and Gio needs it on Linux and macOS. Video,
  PROJ and GDAL bindings need it too. Pure-Go cross-compilation is then gone: each of the six targets needs its own C
  toolchain (llvm-mingw for Windows arm64) or its own CI runner.

### The libraries

| MP uses | Go | Notes |
|---|---|---|
| MAVLink | `bluenviron/gomavlib` | Dialects plus endpoints (serial, UDP, TCP) and routing. Params, missions, FTP and logs are written on top |
| Serial | `go.bug.st/serial` | |
| Video | `bluenviron/gortsplib` (pure-Go RTSP) plus FFmpeg through cgo for decoding, or `go-gst` | |
| Joystick | GLFW's joystick API (Fyne already links GLFW) or SDL bindings | |
| BLE | `tinygo-org/bluetooth` | Windows, macOS, Linux |
| IronPython scripting | **No good embedding.** Run CPython as a separate process, or use Lua/Starlark instead | The weakest scripting story of all options |
| Speech | Call the OS's TTS | |
| Projections, GeoTIFF, KML, shapefiles, polygons | `go-proj`, `godal` (cgo), `orb`/`go-geom`, `go-kml`, `go-shp`, a Clipper port | |
| Charts | `gonum/plot` renders images; few live chart widgets | Weak for the log browser and live graphs |
| Maps | Fyne: a basic OSM widget in `fyne-x`. Gio: nothing maintained | Mostly our own work in both |
| DroneCAN | Retarget MP's DSDL generator to emit Go | |

### Fyne or Gio?

| | Fyne | Gio |
|---|---|---|
| Model | Retained widgets (Material-like) | Immediate mode, GPU renderer |
| Ready widgets | More: forms, tables, trees, dialogs. Good for the 65 setup panels | Few: you build your own kit first |
| High-rate telemetry, HUD, map | Weak: frequent refreshes of many widgets cost; custom drawing means custom renderers | Strong: redraws per frame, like egui/ImGui |
| Text | No complex shaping or RTL | HarfBuzz-grade shaping (`go-text`) with bidi, so Arabic works |
| Docking, accessibility | None | None |
| Stability | 2.x, stable API | Pre-1.0; the API still changes |

**For Mission Planner I'd pick Gio.** The hardest parts of the app are the HUD, the map, the planner's editing and
high-rate telemetry, which is where immediate mode wins. It's also the only native option here with proper text
shaping. Fyne would make the form screens faster to build, then fight the app on everything that moves.

### Effort (person-weeks), same scope as the baseline

| Area | Pikoc Desktop | Java + NetBeans | Rust + egui | Go + Fyne | Go + Gio |
|---|---|---|---|---|---|
| A. Platform prerequisites | 31–48 | 12–20 | 10–16 | 10–16 | 10–16 |
| B. Backend | 80–124 | 55–85 | 70–105 | 60–95 | 60–95 |
| C. User interface | 78–118 | 55–85 | 70–105 | 75–115 | 80–120 |
| D. CI, hardware validation, packaging | 14–23 | 12–20 | 12–20 | 12–20 | 12–20 |
| Stabilisation (15 %) | 30–47 | 20–32 | 24–37 | 24–37 | 24–38 |
| **Total** | **~235–360** | **~155–240** | **~185–285** | **~180–285** | **~185–290** |

How the Go rows were reasoned:
- **A** is like Rust's: mature toolchain, but cgo per target.
- **B is cheaper than Rust's**: easier translation, and gomavlib already does endpoints and routing.
- **C is dearer than egui's**: thinner widget and chart ecosystem, maps from scratch, no docking. Gio also needs its
  own component kit; Fyne needs custom renderers for HUD and map.

At Drone Configurator's pace, I'd guess **7–12 months** for one AI-assisted maintainer, the same as Rust. That's a rough
extrapolation, not a measurement.

### Go compared with the others

- **Against Rust + egui:** about the same total. Go's backend is easier and Rust's UI ecosystem is richer. Go also has
  no answer for Python scripting, and cgo makes its cross-builds harder than Rust's.
- **Against Java:** Java is still cheaper, mainly because WinForms converts to Swing and the NetBeans Platform gives
  docking, options, wizards and property sheets that Go has to build.
- **Licences:** the Go libraries above are MIT, BSD or Apache-2.0, all GPL-compatible.

## Alternative: .NET with Avalonia

Added 2026-12-06 after the question "how about a .NET rewrite with Avalonia?". The facts about MP's code below were
checked in the repository. The Avalonia and .NET library notes are from general knowledge.

### This is a port of the UI, not a rewrite

What the repository already gives this option:

- **The backend is already cross-platform .NET.**
  - 47 of MP's projects target `netstandard2.0`, and 11 more target it alongside something else.
  - `MissionPlannerLib.csproj` already rebuilds the shared sources as a `netstandard2.0` library (the Android/macOS
    build, `LIB` define).
  - The backend libraries use no WinForms at all: `ArduPilot` (MAVLinkInterface, CurrentState, MAVFtp), `Comms`,
    `Mavlink` and `DroneCAN` have none, and `Utilities` has one file.
  - So the ~130 k lines of backend aren't rewritten. They're retargeted to .NET 8/10 and cleaned up.
- **The bundled libraries carry over:**
  - alglib, ProjNet, SharpKml, netDxf, Clipper, SharpZipLib, SQLite and GMap.NET.Core are all .NET Standard.
  - IronPython 3.4 runs on modern .NET on all three OSes. MP's scripting survives, moved to Python 3.
- **Upstream stays merge-able.** MP is actively developed (last commit 2026-12-03). A .NET port can keep taking
  upstream backend fixes, new MAVLink messages and a decade of device quirks for years. Every other option loses that,
  and with it the biggest risk in the whole estimate: the long tail of hardware behaviour.

### What still has to be done

- **Every screen (~150) moves from WinForms to Avalonia.** WinForms on .NET is Windows-only, and Mono's WinForms (how MP
  runs on Linux/macOS today) is unmaintained.
  - A `*.Designer.cs` → AXAML converter (3–5 pw) does most of the layout. The code-behind logic largely carries over.
  - The real work is untangling logic from `MainV2`, `FlightData` (6.9 k lines) and `FlightPlanner` (8.9 k), where UI
    and behaviour are mixed.
- **Windows-only pieces need replacing.** 25 files P/Invoke Windows DLLs (user32, kernel32, setupapi, …), and the rest:

| Windows-only piece | Replacement |
|---|---|
| DirectShow capture | GStreamer, which MP already wraps (`GStreamer.cs`) |
| System.Speech | OS TTS per platform |
| SharpDX/DirectInput joystick | SDL through SDL2-CS or Silk.NET |
| WinUSB, Dokan, registry access | Per-OS code, or drop |
| System.Drawing (Windows-only on .NET 6+) | MP's own SkiaSharp-based `MissionPlanner.Drawing` shim |
| `BinaryFormatter` (removed in .NET 9; 2 files use it) | Another serializer |

- **The UI libraries:**

| WinForms | Avalonia |
|---|---|
| GMap.NET.WindowsForms (3.7 k lines) | Port the control onto GMap.NET.Core, or use Mapsui (Avalonia support) |
| ZedGraph | ScottPlot, LiveCharts2 or OxyPlot (all with Avalonia support) |
| HUD (3.9 k lines, mostly OpenTK) | Skia drawing, or Avalonia's OpenGL control |
| ObjectListView, BSE panels | Avalonia DataGrid/TreeDataGrid, Dock.Avalonia |

- Avalonia brings HarfBuzz text shaping (RTL, so Arabic works), accessibility on Windows and macOS, and support for all
  six targets. .NET 8/10 also runs on all six (`win-arm64`, `osx-arm64`, `linux-arm64`, and their x64 versions).
  Publish self-contained: MP's reflection and `dynamic` make Native AOT and trimming a project of their own.

### Effort (person-weeks), same scope as the baseline

| Area | Java + NetBeans | Rust + egui | Go + Gio | Pikoc Desktop | **.NET + Avalonia** |
|---|---|---|---|---|---|
| A. Platform prerequisites | 12–20 | 10–16 | 10–16 | 31–48 | **6–10** |
| B. Backend | 55–85 | 70–105 | 60–95 | 80–124 | **20–35** |
| C. User interface | 55–85 | 70–105 | 80–120 | 78–118 | **45–70** |
| D. CI, hardware validation, packaging | 12–20 | 12–20 | 12–20 | 14–23 | **10–16** |
| Stabilisation (15 %) | 20–32 | 24–37 | 24–38 | 30–47 | **12–20** |
| **Total** | **~155–240** | **~185–285** | **~185–290** | **~235–360** | **~95–150 (2–3 person-years)** |

How the .NET row was reasoned:
- **A:** self-contained publishing per runtime identifier, installers for six targets, SDL joystick, OS TTS, GDAL
  natives, and the System.Drawing and `BinaryFormatter` cleanup.
- **B is reuse, not a rewrite:** retarget, separate logic from WinForms code-behind, and replace the Windows-only P/Invokes.
- **C:** Designer converter, a GMap.NET port or Mapsui, HUD on Skia, FlightData 5–8, Planner 6–9, the 65 setup panels
  14–24, tools 10–15.
- **D is smaller** because upstream's device handling is kept, not rediscovered.

At Drone Configurator's pace, I'd guess **4–7 months** for one AI-assisted maintainer. That's a rough extrapolation,
not a measurement.

### What it costs besides effort

- **It keeps MP's architecture.** Global static state (`MainV2.comPort`), thread-unsafe sharing and huge code-behind
  files come along unless the port pays to fix them. Each fix makes upstream merges harder. Decide early how far to
  diverge.
- **It isn't Pikoc, and it isn't a clean slate.** It's GPL-3.0 by inheritance. The code is MP's code, so attribution and
  the history should be kept (start from a fork, not a copy). Drone Configurator's clean-room rule still separates the
  two projects.
- **Plugins:** C# plugins that only use the backend API keep working. Plugins with WinForms UI don't.
- **Footprint** is like Java's: a self-contained .NET plus Avalonia app is roughly 70–100 MB and a few hundred MB of memory.
- **The upstream route.** This option is also the one ArduPilot itself could take. Offering the port upstream, or at
  least keeping it merge-compatible, is worth considering before forking for good.

## Alternative: Electron (TypeScript end to end)

Added 2026-12-06 after the question "what if we went all Electron?". Library notes are from general knowledge, except
where marked as checked in the workspace.

### The shape

- **Main process:** a thin shell (windows, menus, dialogs, updater).
- **Backend:** in a `utilityProcess` or worker threads, so MAVLink I/O never blocks windows.
- **Renderer:** the UI, with `contextIsolation` on and no Node in the renderer. A typed IPC bridge connects it to the
  backend.

This is Pikoc Desktop's architecture with Electron instead of the custom CEF host, and TypeScript instead of Pikoc.

### What already exists

**In the workspace (checked):**
- **Drone Configurator's frontend:** ~65 k lines of Vue/TypeScript source (UI kit, raster map engine and tile cache,
  HUD, connect, parameters, part of plan/setup/tune/logs). It runs in Electron as it is. Reuse is legal (MIT into
  GPL-3.0); the clean-room separation note from the decisions section still applies.
- **pikoc-mavlink and Drone Configurator's backend** (~28 k lines without tests) are in Pikoc, which has TypeScript
  syntax. Translating them to TypeScript is close to mechanical: the operations layer (params list/FTP, missions, FTP,
  log download, calibrations, RC override, signing, tlog) and the simulated autopilot come with it. pikoc-mavlink was
  built against node-mavlink 2.3.0 as its interop oracle.

**In the Node/web ecosystem:**

| MP uses | Electron | Notes |
|---|---|---|
| MAVLink | `node-mavlink` (ArduPilot's, the oracle above) | Or the TS translation of pikoc-mavlink |
| Serial | `serialport` | Native module: rebuilt per Electron version and per target |
| Joystick | **The Gamepad API in Chromium** | Free on all three OSes |
| Video | FFmpeg or GStreamer in the backend, decoded with **WebCodecs** (hardware H.264/H.265) or relayed as WebRTC | Chromium can't open RTSP itself |
| BLE | Web Bluetooth (Electron needs a device-picker handler) or `noble` | |
| Speech | `speechSynthesis` | Works on Windows and macOS; Linux needs speech-dispatcher |
| IronPython scripting | **Pyodide** (CPython 3 in WebAssembly, in-process) or a CPython child process | |
| Maps | MapLibre GL, OpenLayers, CesiumJS (3D terrain) | Or Drone Configurator's own engine |
| Charts | uPlot (millions of points, for logs), ECharts | |
| Geo | proj4js, turf, geotiff.js, shpjs, togeojson (KML), dxf-parser, Clipper2 as WebAssembly | |
| Logs and analysis | ArduPilot's own JavaScript tools: UAVLogViewer (DataFlash/tlog/ULog parsing) and WebTools (filter review, PID review, MAGFit, …) | GPL-3.0 like MP. Check each tool's licence |
| SQLite tile cache | `better-sqlite3` | Native module |
| DroneCAN | Retarget MP's DSDL generator to emit TypeScript | |

### What is hard

- **Threads.** MP's shared-state threading becomes an event loop plus workers, the same redesign as for Pikoc. JavaScript
  numbers also need care in protocol code (64-bit values as `BigInt`, 32-bit bitwise operators). Translated code from
  pikoc-mavlink has already solved both.
- **Native modules** (`serialport`, `better-sqlite3`, FFmpeg) need prebuilt binaries for six targets × each Electron
  version. Windows arm64 prebuilds sometimes lag.
- **The upgrade treadmill.** Electron releases every 8 weeks and supports only the latest three majors, so plan a
  standing upgrade task.
- **Weight.** ~150–250 MB installed, a few hundred MB of memory. Weak on low-end ARM field laptops. About the same as
  Pikoc Desktop and Java, far above a native build.

### Effort (person-weeks), same scope as the baseline

| Area | Pikoc Desktop | Java + NetBeans (native screens) | .NET + Avalonia | **Electron** |
|---|---|---|---|---|
| A. Platform prerequisites | 31–48 | 12–20 | 6–10 | **9–15** |
| B. Backend | 80–124 | 55–85 | 20–35 | **55–85** |
| C. User interface | 78–118 | 48–75 | 45–70 | **50–85** |
| D. CI, hardware validation, packaging | 14–23 | 12–20 | 10–16 | **12–18** |
| Stabilisation (15 %) | 30–47 | 19–30 | 12–20 | **19–30** |
| **Total** | **~235–360** | **~145–228** | **~95–150** | **~145–235** |

How the Electron row was reasoned:
- **A:** electron-builder gives installers (NSIS/MSI, dmg with notarisation, AppImage/deb) and auto-update for all six
  targets. What's left is native-module prebuilds (4–6), the video pipeline (4–7) and small items; the Gamepad API
  removes the joystick work.
- **B:** the operations layer and the vehicle session come from translating pikoc-mavlink and Drone Configurator's
  backend (3–6 pw instead of writing them); the rest is ported from MP with a threading redesign, helped by the
  geo/log libraries and ArduPilot's own JavaScript tools.
- **C:** Drone Configurator's frontend is reused in full, and the web ecosystem has the map, chart and 3D libraries.
  The 65 setup panels are still the bulk.
- **D:** Playwright drives Electron directly, so end-to-end tests come cheap.

Drone Configurator's own pace applies directly here (same frontend stack), so the extrapolation is better grounded
than for the other options: roughly **6–9 months** for one AI-assisted maintainer.

### A hybrid worth knowing about: Electron as Pikoc Desktop's host

Keep the Pikoc backend (pikoc-mavlink, Drone Configurator's backend) as a child process speaking Pikoc Desktop's CBOR
protocol, and let Electron replace the custom CEF host. Electron already runs and packages on all six targets, which
removes most of section A's pikoc-desktop porting. The Pikoc backend gaps (video, DroneCAN, compiler contingency) stay.
Estimate: **~170–270 pw**. That's the cheapest way to ship with Pikoc inside.

### Electron compared with the others

- **Against Java + NetBeans:** about the same cost. Electron wins on maps, video (WebCodecs), charts, end-to-end
  testing, reuse of Drone Configurator and ArduPilot's JavaScript tools, and the size of the hiring pool. Java wins on
  translating C# (threads map directly) and on a ready desktop framework (docking, options, wizards).
- **Against .NET + Avalonia:** .NET is still clearly cheapest, because it keeps MP's backend and can keep merging
  upstream.
- **Against Pikoc Desktop:** the same architecture, ~90 pw cheaper and without the compiler and host risk, but not Pikoc.

## Other options for getting to six platforms

Added 2026-12-06 after the question "what other options are there?". The first option was checked in the repository;
the rest are from general knowledge.

### 1. MP's own route: WinForms drawn with Skia, on modern .NET (checked)

**MP already runs its real WinForms screens off Windows.**
- The `ExtLibs/mono` submodule is the MP author's fork of Mono (`meee1/mono`). `Xamarin.csproj` builds Mono's managed
  `System.Windows.Forms` (`mcs/class/System.Windows.Forms/System.Windows.Forms-net_4_x.csproj`) from it.
- A custom `XplatUI` driver (`XplatUIMine`) draws every control with SkiaSharp into a Xamarin.Forms `SKCanvasView`
  (`ExtLibs/Xamarin/Xamarin/GCSViews/WinForms.xaml.cs`), turning touch and keys into `WM_*` messages.
- That's how the Android, iOS and macOS builds (`Xamarin.MacOS`) work.
- It's active: recent commits are "Android: pinch to zoom the map through simulated WM_GESTURE", "mono: restore control
  double buffering under XplatUIMine" and "Skia WinForms: draw the borders of plain controls".
- The catch: **Xamarin is discontinued.** `mac.yml` notes that the Xamarin Homebrew casks were deleted in
  August/September 2026 and installs Mono 6.12 and Xamarin.iOS from archived packages.

**The option:** move this stack to .NET 8/10 and give it a desktop host instead of Xamarin.Forms: a window from
SDL3/Silk.NET (or an Avalonia window with a Skia surface), one native window per WinForms top-level form, input, IME,
clipboard, DPI. **Every MP screen and all of its logic run unchanged** on all six targets, and upstream merges keep
working, UI included.

| Work | pw |
|---|---|
| Build Mono's WinForms + `XplatUIMine` on modern .NET | 4–8 |
| Desktop host: windows, dialogs, input, IME, clipboard, DPI, GPU-backed Skia | 6–10 |
| Windows-only pieces (DirectShow, System.Speech, DirectInput, WinUSB, Dokan, `BinaryFormatter`), as in the Avalonia option | 6–10 |
| Native dependencies and installers for six runtime identifiers | 4–6 |
| Fixing Mono WinForms rendering and behaviour bugs across ~150 screens | 8–15 |
| CI, SITL e2e, hardware validation | 8–12 |
| Stabilisation (15 %) | 5–9 |
| **Total** | **~40–70 pw** |

**Against it:**
- You own a WinForms implementation that nobody else maintains any more (Mono went to WineHQ in 2024).
- The look stays MP's, and dated.
- No accessibility.
- The map and HUD need Skia's GPU backend to perform.

**For it:** this is the route ArduPilot itself has to take to get off Xamarin. **Talk to MP's maintainer first**: it
may be work they'd take upstream, which makes it the cheapest option and the least fork-like.

### 2. Stopgaps with no real port

- **.NET Framework 4.8.1 on Windows arm64:** it runs natively on Arm64, so Windows arm64 mainly needs arm64 native
  libraries (SkiaSharp, GDAL, …). A few pw.
- **Mono on Linux** (x64 and arm64), as today. Mono is in maintenance only.
- **Wine/CrossOver packaging:** a few pw, but serial/USB devices and performance are poor, especially on macOS.

These are fine for buying time, not as a destination.

### 3. Other full ports

| Option | pw | For | Against |
|---|---|---|---|
| **Uno Platform** (.NET, WinUI XAML drawn with Skia) | ~100–160 | Like Avalonia: keeps MP's .NET backend and upstream merges. MP already has an Uno experiment (`ExtLibs/uno`) | Smaller desktop community than Avalonia. (MAUI is out: no Linux) |
| **Extend QGroundControl** (C++/Qt/QML) to MP's ArduPilot features | ~90–160 | Already a cross-platform GCS with map, video, missions, params; no rewrite of the basics | QGC is PX4-first, ArduPilot setup and tools are thinner, and upstream priorities aren't ours. Official arm64 desktop builds are limited |
| **C++/Qt 6** rewrite | ~220–330 | The most complete toolkit: Location, Multimedia, SerialPort, Bluetooth, Charts, SQL; all six targets (Windows arm64 from Qt 6.8) | C# to C++ is the most expensive translation; QtGamepad is gone in Qt 6 |
| **Python + PySide6** (pymavlink, MAVProxy modules) | ~160–250 | ArduPilot's reference MAVLink library and tools; Python scripting for free | Packaging Python for six targets is painful; heavy log analysis needs numpy |
| **Kotlin + Compose Multiplatform** (JVM) | ~150–235 | Like Java, but Kotlin maps C# better (properties, extension functions, operators, nullability); a modern declarative UI on Skia | No docking framework or mature map widget; smaller desktop ecosystem than Swing/NetBeans |
| **Flutter desktop** (Dart) | ~190–290 | Good maps (`flutter_map`), video (`media_kit`), serial; one modern UI | Threading redesign (isolates); Windows arm64 support is recent; no Python |
| **Browser app** (PWA, no install) + a tiny local bridge | ~130–210 | Zero install, always current. Web Serial, WebUSB, Gamepad and WebCodecs in Chrome/Edge on all six platforms. Reuses Drone Configurator's frontend; ArduPilot's WebTools already work this way | Browsers can't open UDP/TCP, so SITL and network links need the bridge (one small Go/Rust binary). No Firefox or Safari |
| **wxWidgets** (C++), **Lazarus** (Free Pascal) | — | Native widgets; WinForms-like RAD design | The C++ translation cost of Qt with a weaker toolkit; Lazarus on Windows arm64 is immature. Not recommended |

### All options, cheapest first

| Option | pw |
|---|---|
| WinForms on Skia, modern .NET (MP's own route) | ~40–70 |
| .NET + Avalonia | ~95–150 |
| Uno Platform | ~100–160 |
| Extend QGroundControl | ~90–160 (high uncertainty) |
| Browser app + bridge | ~130–210 |
| Java + NetBeans (native screens) | ~145–228 |
| Electron | ~145–235 |
| Kotlin + Compose | ~150–235 |
| Python + PySide6 | ~160–250 |
| Electron hosting the Pikoc backend | ~170–270 |
| Rust (Tauri / egui), Go (Fyne / Gio) | ~170–290 |
| Flutter | ~190–290 |
| C++/Qt rewrite | ~220–330 |
| Pikoc + pikoc-desktop | ~235–360 |

## Scope decision: Python scripting is not ported

Decided 2026-12-06. This section applies to every option above and supersedes what they say about scripting.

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
review, and **the Python runtime in the package**: Pyodide (~10+ MB), CPython per target, Jython or IronPython.

### What still has to be decided: graph expressions

Without Python, the log browser needs its own evaluator: a small, safe expression language (arithmetic, fields,
functions) plus the commonly used `mavextra` helpers, as **1–3 pw** on every platform except:
- **Python + PySide6**, where it's native;
- **the .NET routes**, which can keep IronPython internally for expressions only, at no cost.

The other choice is to drop custom expressions and keep only the predefined graphs, which costs nothing. The figures
below assume the evaluator is built.

### The effect, per option (person-weeks, 15 % stabilisation included)

| Option | Scripting would have cost | Before | **After** |
|---|---|---|---|
| WinForms on Skia, modern .NET (MP's route) | 0.5–1 (IronPython kept as is) | ~40–70 | **~39–69** |
| .NET + Avalonia | 1–2 (IronPython 3.4) | ~95–150 | **~94–148** |
| Uno Platform | 1–2 | ~100–160 | **~99–158** |
| Extend QGroundControl | 4–6 (QGC has none) | ~90–160 | **~87–157** |
| Browser app + bridge | 3–5 (Pyodide) | ~130–210 | **~128–208** |
| Java + NetBeans (native screens) | 2–4 (Jython) | ~145–228 | **~144–227** |
| Electron | 3–5 (Pyodide in a worker) | ~145–235 | **~143–233** |
| Kotlin + Compose | 2–4 (Jython/GraalPy) | ~150–235 | **~149–234** |
| Python + PySide6 | 0.5–1 (it's Python) | ~160–250 | **~159–249** |
| Electron hosting the Pikoc backend | 3–5 | ~170–270 | **~168–268** |
| Rust + Tauri / Rust + egui | 3–5 (pyo3) | ~170–260 / ~185–285 | **~168–258 / ~183–283** |
| Go + Fyne / Go + Gio | 4–6 (CPython subprocess) | ~180–285 / ~185–290 | **~177–282 / ~182–287** |
| Flutter | 4–6 (CPython subprocess) | ~190–290 | **~187–287** |
| C++/Qt rewrite | 3–5 (embedded CPython) | ~220–330 | **~218–328** |
| Pikoc native (ImGui) | 5–8 (CPython through C interop, isolated workers) | ~230–350 | **~225–344** |
| Pikoc + pikoc-desktop | 5–8 | ~235–360 | **~230–354** |

How the "After" column was computed: low = before − scripting low + evaluator low; high = before − scripting high +
evaluator high; both ×1.15 for stabilisation.

**The ranking doesn't change.** The saving is 1–3 % everywhere. It's largest where embedding Python was hardest
(Pikoc, Go, Flutter, QGC) and close to nothing where Python came free (.NET, PySide6). For the .NET routes, *removing*
IronPython also means diverging from upstream in `FlightData.cs` and `LogBrowse.cs`, which makes merges harder. There,
keeping it costs almost nothing.

The less visible benefits are worth more than the person-weeks:
- smaller packages, with no Python runtime per target;
- no script sandbox to secure;
- no scripting API to keep stable across releases.

### What to tell MP users who script

Their scripts don't carry over. The supported route is **outside the app**: the ground station forwards MAVLink (a UDP
output, already in scope as "Forward MAVLink to other programs"), and users script with pymavlink, MAVProxy modules or
MAVSDK against that. It's more robust than in-process scripting, and it works whichever platform is chosen. Document it
with ports of the most useful example scripts (takeoff, RC override, parameter changes).

## Scope decisions for the Electron route: one theme, English only

Decided 2026-12-06:
- **Drone Configurator's dark theme is the only theme** (no high-contrast, no light).
- **English only** (no translations, no RTL).

What this removes from the Electron estimate:
- converting the 1,260 `.resx` files to catalogs in ~17 languages;
- keeping every string translated as screens change (Drone Configurator's "every key in every language" rule);
- the RTL pass and its gallery checks;
- the second token set and its screenshots.

That's about **3–6 pw** before stabilisation. **Electron: ~143–233 → ~140–226 pw.** For the other options the saving
is similar in size (translations and RTL were part of every UI estimate). The ranking doesn't change.
