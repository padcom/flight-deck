# What Flight Deck lacks compared with Mission Planner

Compared on 2026-12-07: Flight Deck `c686ac9` with Mission Planner `adbcb309d`, both by reading their source, screen by screen.
Nothing was run for it. A sample of the important gaps was checked a second time; the rest was not, so check an entry
against the code before starting work on it.

## Next: what changed upstream since then

Checked on 2026-12-13 against Mission Planner `261271928` (3 commits since `adbcb309d`) and Methodic Configurator `76883e9b`
(47 commits since `373fcdd`, the wizard's source). Each ticket names the upstream commits it follows.

1. (H) **Remote ID: a UK operator ID's private key is broadcast.** A CAA operator ID is `GBR` and 13 characters, then a 3-character
   private key that must not be sent. `apps/backend/src/remoteId.ts` sends the whole ID typed. Send only the first 16 characters when
   it matches (Mission Planner's pattern: `^\s*(GBR[0-9a-z]{13})\W?[0-9a-z]{0,3}\s*$`), and say on the Remote ID page that the
   key is left out. MP `261271928`.
2. (M) **No reboot asked after a QuadPlane's frame is changed.** ArduPlane builds the VTOL motors and tilt only when it starts, but
   `Q_FRAME_CLASS`, `Q_FRAME_TYPE` and `Q_TILT_TYPE` have no RebootRequired in the definitions, so `tellReboot`
   (`apps/ui/src/commands/params.ts`) says nothing and a motor test drives the old frame. Keep a list of such names next to the
   definitions' flag. AMC `41c62c41`.
3. (M) **Wizard: QuadPlane steps.** A plane with `Q_ENABLE` gets only a plane's steps. Add from AMC: the VTOL frame class and type
   (with the reboot of 2), the motor PWM type and its limits for digital ESCs (`Q_M_PWM_*`), the motor test, `SCHED_LOOP_RATE` 300,
   and the built-in VTOL Quicktune (`QWIK_ENABLE` 1, the Lua script's `QUIK_ENABLE` 0) before the MAGFit flight. Shown only when
   `Q_ENABLE` is on. AMC `8d36ef1e`, `2128b734`, `bd41e749`, `678072a4`, `794e6710`, `782809e1`.
4. (M) **Wizard: a plane's servo outputs as an assistant**, as AMC's new `plane_servo_setup`: a function for each output, grouped
   (controls, propulsion, the rest), a warning when a motor is on two outputs, the default or a safe 1400/1500/1600 travel, motors
   1000–2000; for a QuadPlane the tilt servos (`Q_TILT_ENABLE`, `Q_TILT_MASK`) and, on a single or dual frame, a tailsitter or a
   bicopter, never both set. AMC `7eec10ab`.
5. (L) **Wizard: a plane's RTL altitude** (`RTL_ALTITUDE`) is shown before the first flight. AMC `8c947182`.
6. (L) **Wizard: copter steps from AMC `76883e9b`.** `tools/methodic/steps.py` brings only a link to the OSD Parameter Screen
   Editor on the OSD step (checked by running it).

Looked at and not needed: MP's signing keys lost when the network changes (Flight Deck keeps the passphrases in the system's
keeper of secrets, not by the computer's address); AMC's definitions fetched again after the firmware changes (Flight Deck fetches
them for each firmware version); AMC's firmware upload to a board only in its bootloader (Flight Deck already waits for one); AMC's
moves of battery, ESC and GNSS parameters between steps (they are taken from the vehicle or set by Flight Deck's own pages). AMC's
plane, rover and helicopter steps are still mostly a copter's (a plane has the copter's motor notch, throttle controller, precision
landing and optical flow), so `tools/methodic/vehicles.py` stays; only their QuadPlane parts are taken.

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
  steps are Flight Deck's, from ArduPilot's guides, as Methodic Configurator's are still copies of a multicopter's; QuadPlanes get a
  plane's steps; the steps done are kept on this computer, not with the vehicle

The pages are laid out as Mission Planner's since 0.1.4 ([`SETUP.md`](SETUP.md)), but for the Full Parameter List, whose design is on purpose.

- (L) **ADSB:** the flight identification, the aircraft registration and Find
- **RTK:** u-blox, Septentrio and Unicore bases are there, but were never tried with one
- **DroneCAN:** a node's firmware is replaced, and SLCAN adapters are used, but that was never tried with a real one
- **Firmware:** DFU is there, but was never tried with a board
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
