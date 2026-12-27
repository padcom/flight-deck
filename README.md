# Flight Deck

A ground control station for [ArduPilot](https://ardupilot.org) vehicles on Windows, macOS and Linux. It's a rewrite of
[Mission Planner](https://github.com/ArduPilot/MissionPlanner) in Electron, TypeScript and Vue, with a new look and the layout
Mission Planner users expect.

**[Website](https://padcom.github.io/flight-deck/)** · **[Download](https://github.com/padcom/flight-deck/releases/latest)** ·
[Get started](#get-started) · [What's missing](#what-works-and-whats-missing) · [Get help](#get-help) · [Development](#development)

![Flight Data: the artificial horizon, and a map with a simulated copter flying a mission](website/images/flight-data.webp)

## What it does

- **Flight Data:** HUD, live map, action buttons you choose, pre-flight checks, gauges and messages, in panes you can rearrange.
  A recorded voice says the flight mode, the waypoints and the warnings.
- **Flight Planner:** missions, landings, searches, camera surveys, geofences and rally points, drawn on the map.
- **Setup:** firmware, frame, calibration, radio, flight modes, the transmitter's switches, failsafes and optional hardware, laid out as in Mission Planner.
  Each page [links to ArduPilot's guide](docs/SETUP.md).
- **Wizard:** a multicopter, helicopter, plane, QuadPlane or rover set up and tuned step by step, in the manner of ArduPilot's
  [Methodic Configurator](https://github.com/ArduPilot/MethodicConfigurator): why each step is done, the values it proposes for
  your vehicle, and the page where it is done.
- **Config:** tuning, OSD, and the full parameter list with ArduPilot's descriptions.
- **Logs:** graphs, maps, FFT and automatic analysis.
- **Tools:** 3D map, MAVLink inspector, simulation and more.

Press <kbd>Ctrl</kbd>+<kbd>K</kbd> anywhere to find a command or a parameter.

Besides English, Flight Deck is in Polish, German, Italian, French, Ukrainian, Spanish, Portuguese, Dutch, Romanian, Hungarian, Czech, Slovak, Slovene, Croatian, Bosnian, Serbian (Cyrillic and Latin), Montenegrin, Macedonian, Chinese (simplified), Japanese and Korean. It starts in your computer's language;
to change it, go to **Config › Application**. The voice speaks English (American or British), German, Spanish, Italian, Polish and Portuguese;
its language is chosen there too. The translations are machine-made, so
[corrections](https://github.com/padcom/flight-deck/issues) are welcome.

## Get started

1. **Download** the file for your computer from the [latest release](https://github.com/padcom/flight-deck/releases/latest):

   | Your computer | File name ends with |
   |---|---|
   | Windows 10 or 11 | `win-x64.exe`, or `win-arm64.exe` for ARM |
   | macOS 12 or newer | `mac-arm64.dmg` for Apple silicon, `mac-x64.dmg` for Intel |
   | Debian, Ubuntu | `linux-amd64.deb`, or `linux-arm64.deb` for ARM |
   | Other Linux | `linux-x86_64.AppImage`, or `linux-arm64.AppImage` for ARM |

2. **Open it.** The installers aren't signed yet, so your system asks first:
   - Windows: choose **More info**, then **Run anyway**.
   - macOS: try to open it once, then choose **Open Anyway** in **System Settings › Privacy & Security**.
   - Linux: make an AppImage executable (`chmod +x`). On Debian and Ubuntu an AppImage also needs FUSE 2:
     `sudo apt install libfuse2t64` (on releases before Debian 13 and Ubuntu 24.04 the package is `libfuse2`). The `.deb`
     doesn't need it.
   - Linux, for USB connections: you may need to join the `dialout` group (`sudo usermod -aG dialout $USER`), then log out
     and in again.
3. **Try it without a drone.** Choose **Simulator** at the top right for a simple simulated copter.
4. **Connect your vehicle.** Take the propellers off, plug the flight controller in over USB, choose **Connect…** and pick its
   serial port. Then download the parameters from Setup. For other connections, see
   [Connecting to a vehicle](#connecting-to-a-vehicle).

To set up the drone itself, follow ArduPilot's guides for [Copter](https://ardupilot.org/copter/),
[Plane](https://ardupilot.org/plane/), [Rover](https://ardupilot.org/rover/) or [Sub](https://ardupilot.org/sub/). They show
Mission Planner; Flight Deck's Setup and Config pages have the same names in English and the same layout, and each links to its guide.
**Coming from Mission Planner?** [`docs/SETUP.md`](docs/SETUP.md) lists every page with ArduPilot's guide to it, and what's different.

## What works, and what's missing

Version 0.9.0 covers most of what Mission Planner does day to day. Copter, Plane, QuadPlane, Rover and Sub have each completed a
mission with it in ArduPilot's simulator. **It has not been flown on a real aircraft yet.** The simulator, planning, logs and
bench setup are good places to begin. For your first flights, keep the RC transmitter in hand and a ground station you trust nearby.

Trying it doesn't commit you to anything: your settings and mission live on the vehicle, so you can go back to Mission Planner
whenever you like.

- **Help us test.** These are built, but haven't been tried with real hardware: RTK base stations, SiK radio firmware updates,
  DroneCAN updates and SLCAN adapters, Bluetooth LE, Remote ID and ADS-B transponders, antenna trackers and
  proximity sensors. [Tell us how it went](https://github.com/padcom/flight-deck/issues).
- **Planned:** video under the HUD, several vehicles and swarms, Lua scripting of the app, signed installers, and automatic
  updates on macOS.
- **Use Mission Planner for:** ESC calibration and secure boot pages, joystick control, downloading maps ahead for
  offline use, Google and Bing maps, Python scripts and plugins, themes, firmware older than
  ArduPilot 4.4, and Android.

The full comparison is in [`docs/PARITY.md`](docs/PARITY.md).

## Get help

- **With your drone** (wiring, tuning, arming, how it flies): the [ArduPilot forum](https://discuss.ardupilot.org/) or
  [Discord](https://ardupilot.org/discord).
- **With Flight Deck:** [open an issue](https://github.com/padcom/flight-deck/issues).

## Connecting to a vehicle

**Connect…** in the top bar (or the palette, Ctrl+K: "Connect to a vehicle") asks how to connect. The fields that
don't apply to the chosen connection are ignored.

| Connection | Use it for | Fields |
|---|---|---|
| Serial port | A flight controller on USB, or a telemetry radio (SiK, RFD900) on its USB adapter | **Serial port**: the ports the computer has now, USB devices first (on macOS the `/dev/cu.*` device). **Baud rate**: 115200 for USB (the speed is ignored over USB, any works), 57600 for SiK radios, or the `SERIALn_BAUD` of the port the radio is wired to (921600 is common for fast UARTs) |
| UDP: listen for the vehicle | A vehicle or bridge that sends to this computer: SITL, MAVProxy, mavlink-router, an ESP8266/ESP32 WiFi bridge in client mode | **Host**: this computer's address to listen on, `0.0.0.0` (the default) for every interface. **Port**: 14550. Flight Deck answers whoever sends first |
| UDP out: send to the vehicle first | A vehicle that waits for a ground station before it talks, at a known address (a WiFi bridge as an access point, often `192.168.4.1`, port 14550 or 14555) | **Host**: the vehicle's address. **Port**: its port |
| TCP | SITL (port 5760), a MAVLink router or a serial-to-TCP bridge | **Host** and **Port** of the vehicle's end |

The dialog lists the serial ports as it opens; plug the vehicle in first. "List serial ports" in the palette shows them
too. The link is up once the vehicle's heartbeat is heard (within 5 s); then the window's title says which vehicle is connected. If it isn't heard, check the cable or radio, the baud rate, and for UDP that no other program (Mission Planner,
QGroundControl, MAVProxy) holds port 14550 and that the firewall lets UDP in.

**Parameters.** Setup and Config need the vehicle's parameters: **Download parameters** gets them. Flight Deck asks the
vehicle for its parameter file over MAVLink FTP first (`@PARAM/param.pck`, a few seconds even over a radio); a vehicle
without FTP, or one where it fails, sends them one by one as the parameter list (about 1000 parameters for a Copter:
seconds on USB, up to a minute or more over a 57600 radio), with the count shown as they arrive. Parameters the list
misses are asked for again. Then the parameter descriptions for the vehicle's firmware are read from ArduPilot's server
(or the copy kept from last time). To have them before you
go where there is no internet, run "Download parameter definitions for offline use" from the palette (Ctrl+K); it is also offered
when Flight Deck starts and has none.

## Development

You need Git, Node 26.9 or newer, and pnpm 12 (`npm install -g pnpm@12.26.0`).

```sh
git clone https://github.com/padcom/flight-deck.git
cd flight-deck
pnpm install
pnpm dev          # the app, with the UI hot-reloading
```

You don't need a drone: **Simulator** in the app is enough for most work.

| Command | What it does |
|---|---|
| `pnpm check` | Lint, types, dependency and licence rules, unit tests. Run it before you push |
| `pnpm build && pnpm e2e` | End-to-end tests of the built app |
| `FLIGHT_DECK_SITL=<ArduPilot folder> pnpm e2e sitl` | The app with ArduPilot's simulator, [built from source](https://ardupilot.org/dev/docs/sitl-simulator-software-in-the-loop.html) (`./waf configure --board sitl && ./waf copter plane rover sub`) |
| `pnpm gallery` | The style guide of the UI's controls |
| `pnpm build && pnpm run package` | This system's installer, in `apps/desktop/release/out` |

**Where things are:**

- `apps/desktop`: Electron's main process. `apps/backend`: the process that talks to vehicles. `apps/ui`: the interface (Vue).
- `packages/`: the parts they share, such as MAVLink, logs, the map and the controls.
- `apps/ui/src/i18n/locales`: the English text, and a file for each language in `translations/`. A new text goes into all of them
  (`pnpm check:translations` says what's missing).
- `website/`: the website, plain HTML and CSS, published from `main`.
- `docs/`: [`SETUP.md`](docs/SETUP.md) is for users (the same links are in `apps/ui/src/config/guides.ts`). For developers, start with [`REQUIREMENTS.md`](docs/REQUIREMENTS.md). The structure is in [`MONOREPO.md`](docs/MONOREPO.md), the UI
  architecture in [`ELECTRON-UI.md`](docs/ELECTRON-UI.md).

**A release:** set the version in `apps/desktop/package.json`, say what changed in `CHANGELOG.md`, push, then push the tag
(such as `v0.1.0`). The installers of every system are built and put into a draft release on GitHub; publishing it offers it as
an update.

## Licence

Flight Deck as a whole is licensed under the [GNU General Public License v3.0](LICENSE): parts of it are derived from
Mission Planner (© Michael Oborne and contributors, GPL-3.0). Packages that don't use Mission Planner as a source are
MIT; each package's `LICENSE` file and `package.json` say which (see [`docs/LICENSING.md`](docs/LICENSING.md)).

Flight Deck is not affiliated with or endorsed by the ArduPilot project or Mission Planner.

Map imagery in the pictures: Esri, Maxar, Earthstar Geographics, and the GIS User Community.
