# What Flight Deck lacks compared with Mission Planner

Compared on 2026-12-07: Flight Deck `c686ac9` with Mission Planner `adbcb309d`, both by reading their source, screen by screen.
Nothing was run for it. A sample of the important gaps was checked a second time; the rest was not, so check an entry
against the code before starting work on it.

Brought up to Mission Planner `024f9e5db` and Methodic Configurator `1745b9a5` on 2026-12-27 (after `8563161a0` and `c4dd693f` on
2026-12-22, version 0.8.2, and `261271928` and `76883e9b` on 2026-12-13, version 0.8.0): what changed in them since is either in, or
not needed. Not needed on 2026-12-27: MP's third parameter of LOITER_UNLIM named a radius (Flight Deck's form has the radius and the
direction already); AMC's 4.7 names and scale of the PSC parameters (Flight Deck does not rename the parameters of older files); AMC's
board ids, PID adjustment script and MCP server. AMC's wizard steps did not change.
Not needed on 2026-12-22: MP's SBS-1
callsign kept over MSG,5 and MSG,6 (Flight Deck already keeps it); AMC's idle link drained (Flight Deck reads every packet as it
comes); AMC's bootloader found by its USB identity (Flight Deck looks at every port that appears, and checks the board id); AMC's
board ids (Flight Deck takes them from ArduPilot's manifest); AMC's temperature calibration fixes, MCP server and installers.
Not needed on 2026-12-13: MP's signing keys lost when the network changes (Flight Deck keeps the passphrases in
the system's keeper of secrets); AMC's definitions fetched again after the firmware changes (Flight Deck fetches them for each
version); AMC's firmware upload to a board only in its bootloader (Flight Deck waits for one); AMC's moves of battery, ESC and GNSS
parameters between steps (they are taken from the vehicle or set by Flight Deck's own pages).

**(H)** matters for ordinary flying or setup, **(M)** matters to some users, **(L)** is rarely used. What is done is taken out of the list. "Partly" means that some of it
exists.

## Connecting and the application

- (M) **Installers and updates:** no update was ever installed; not signed (R8c);
  macOS's updates are fetched by hand
- **Bluetooth LE** is there (Nordic's UART service), but was never tried with a device

## Flight Data

- (L) **The voice** (since 0.6.0): it speaks six languages only, its words can't be changed in the app, and its warning of a low battery goes by
  the charge, not the voltage (the vehicle's own warning of that is spoken too)

## Setup and Config

- (L) **The wizard** (since 0.7.0, Flight Deck's own): its steps' texts are in English only; a plane's, a rover's and a helicopter's
  steps are Flight Deck's, from ArduPilot's guides, as Methodic Configurator's are still mostly copies of a multicopter's, but for a
  QuadPlane's steps and a plane's outputs, which are taken from them (0.8.0); the steps done are kept on this computer, not with the
  vehicle

The pages are laid out as Mission Planner's since 0.1.4 ([`SETUP.md`](SETUP.md)), but for the Full Parameter List, whose design is on purpose.

- (L) **ADSB:** the flight identification, the aircraft registration and Find
- **RTK:** u-blox, Septentrio and Unicore bases are there, but were never tried with one
- **DroneCAN:** a node's firmware is replaced, and SLCAN adapters are used, but that was never tried with a real one
- **SiK Radio:** the firmware is replaced, and what each setting can be, the key and the RC failsafe are read and set, but that was
  never tried with a radio
- **Remote ID** is there, but was never tried with a transmitter

## Left out by decision

Secure and ESC calibration pages, the joystick, more of simulation (ArduPilot's `sim_vehicle.py` is used, over UDP) and more of maps
downloaded ahead, Standard and Advanced Params, Install Firmware Legacy and Script REPL (the user); Python scripts, plugins, themes, HIL, AVR and APM2,
tlog thumbnails, Dowding, Dronelogbook, MAVFTP as a drive (R4, R10, R11); Google and Bing maps (R39); firmware before 4.4 (R1a); the
dropped tools of the testing screen (D19). After parity (R4a): video, several vehicles and swarms, Lua scripting.

Dropped while the list was closed, each for a reason:
- another ground station's change of the fences, the rally points or a mission of the same length: ArduPilot gives no sign of it
- MicroDrone's output: a protocol of its own for one old maker, and Mission Planner's own sums for it are wrong
- SRTM3: the finer SRTM1 is used, and the server has that for the far north too
- the parameter commit: ArduPilot refuses it
- splitting logs: Mission Planner has no such thing in its code
- the generator: it is a plugin
- the terminal's SSH, its shell of PX4 and the buttons of APM's command line: for firmware that ArduPilot no longer makes
- the SiK radios' country lock: it can't be undone
- the survey's jumps between split flights (a mission goes on from any waypoint) and its range of the ground's height (the Elevation
  panel shows it)

A component other than the autopilot is not flown with, as Mission Planner lets one: only its parameters are read and set, so that
what may be done in the air is still judged by the autopilot.
