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
