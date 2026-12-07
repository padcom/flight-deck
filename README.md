# Flight Deck

A ground control station for ArduPilot vehicles: flight data, flight planning, setup and configuration, logs and
tools, on Windows, macOS and Linux (x64 and arm64). It's a rewrite of
[Mission Planner](https://github.com/ArduPilot/MissionPlanner) in Electron, TypeScript and Vue, organised the way
Mission Planner users expect, with a new look.

**Status:** early development. Nothing to fly with yet.

## Development

Requires Node 26 and pnpm 12 (`corepack enable`).

```sh
pnpm install
pnpm dev          # the app, with the UI hot-reloading
pnpm check        # lint, types, dependency and licence rules, unit tests
pnpm build && pnpm e2e
pnpm build && pnpm run package   # this system's installer, in apps/desktop/release/out
```

**A release:** set the version in `apps/desktop/package.json`, say what changed in `CHANGELOG.md`, push, then push the tag
(`v0.1.0`). The installers of every system are built and put into a draft release on GitHub; publishing it offers it as an update.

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
too. The link is up once the vehicle's heartbeat is heard (within 5 s); then the top bar reads "Connected to …, vehicle
N". If it isn't heard, check the cable or radio, the baud rate, and for UDP that no other program (Mission Planner,
QGroundControl, MAVProxy) holds port 14550 and that the firewall lets UDP in.

**Parameters.** Setup and Config need the vehicle's parameters: **Download parameters** gets them. Flight Deck asks the
vehicle for its parameter file over MAVLink FTP first (`@PARAM/param.pck`, a few seconds even over a radio); a vehicle
without FTP, or one where it fails, sends them one by one as the parameter list (about 1000 parameters for a Copter:
seconds on USB, up to a minute or more over a 57600 radio), with the count shown as they arrive. Parameters the list
misses are asked for again. Then the parameter descriptions for the vehicle's firmware are read from ArduPilot's server
(or the copy kept from last time).

How it's built: [`docs/`](docs). Start with [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md); the structure is in
[`docs/MONOREPO.md`](docs/MONOREPO.md), the UI architecture in [`docs/ELECTRON-UI.md`](docs/ELECTRON-UI.md).

## Licence

Flight Deck as a whole is licensed under the [GNU General Public License v3.0](LICENSE): parts of it are derived from
Mission Planner (© Michael Oborne and contributors, GPL-3.0). Packages that don't use Mission Planner as a source are
MIT; each package's `LICENSE` file and `package.json` say which (see [`docs/LICENSING.md`](docs/LICENSING.md)).

Flight Deck is not affiliated with or endorsed by the ArduPilot project or Mission Planner.
