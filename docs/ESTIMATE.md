# Estimate: rewriting Mission Planner in Pikoc

Date: 2026-12-06. Source analysed: `ardupilot/MissionPlanner` at `adbcb309d` (2026-12-03).
Target: Windows, Linux and macOS, each on x64 and arm64 (six targets).

## Summary

| | Person-weeks (senior dev, tests included) |
|---|---|
| A. Platform prerequisites (pikoc-desktop, devices, video) | 31–48 |
| B. Backend in Pikoc (protocols, state, logs, geo, tools) | 80–124 |
| C. User interface (TypeScript in Pikoc Desktop's CEF host) | 78–118 |
| D. Cross-platform CI, hardware validation, packaging | 14–23 |
| Stabilisation (15 %) | 30–47 |
| **Total, full parity** | **~235–360 (4.5–7 person-years)** |
| Total with the suggested scope cuts (below) | ~200–310 |

With AI-assisted throughput like Drone Configurator's (one maintainer, 1,134 commits in 30 days), the calendar time is
roughly **8–14 months** to broad parity. Most of that is the long tail: hardware validation, the five platforms that aren't
Linux arm64, and the many small setup screens. Writing new code is the smaller part.

Four decisions change the number more than any line in the tables. They are listed at the end.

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
