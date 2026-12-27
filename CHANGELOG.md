# Change log

What changed for those who use Flight Deck, newest first.

## 0.10.0 (not released yet)

- Setup begins with "Before First Use": the steps this kind of vehicle needs before it can arm at all (Copter, helicopter, Plane,
  QuadPlane, Rover and Sub each have their own), whether each is done by the vehicle's own parameters, and a button to the page where
  you do it. Under them is what the vehicle itself says keeps it from arming.
- ArduPilot's parameter definitions (what each parameter does, its unit and its values) can be downloaded ahead, for a vehicle and a
  firmware version you choose, to have them without internet: "Download parameter definitions for offline use" in the palette. While
  there are none on the computer, Flight Deck has you download them as it starts; without internet it goes on, and asks at the next
  start.

## 0.9.0

Kept in step with Mission Planner and ArduPilot's Methodic Configurator, as they were on 2026-12-26.

- Logs: the rangefinders are checked: those set up but not found by the vehicle, those that gave no reading while it was armed,
  and those facing down that read more than 10 cm off their ground clearance before the first arming.
- Logs: the autopilot's long loops deserve a look above 15 % in any 10 seconds, as ArduPilot's documentation has it, not above 5 %
  of the whole log: a few are normal, as while arming.
- Logs: a log without arming messages has the time the vehicle was armed from its power messages.

## 0.8.2

Kept in step with Mission Planner and ArduPilot's Methodic Configurator, as they were on 2026-12-22.

- The sensors ArduPilot added lately are named in the device ids: the ADIS16607, LSM6DSV32X, LSM6DSK320X, ICM56686 and
  ZeroOne SCH16T IMUs, the AK09940A compass, the AUAV and scripting airspeed sensors; compass 0x13 is the MMC5983 and IMU 0x3E the
  LSM6DSV16X (as Mission Planner names them now).
- Logs: the board's voltage, and the servos', are checked against the least ArduPilot arms with (BRD_VBUS_MIN, BRD_VSERVO_MIN)
  while the vehicle was armed. A board that does not measure its voltage no longer shows a spread of "NaN V", marked good.
- The wizard: a rangefinder step for multicopters, planes and rovers; on a QuadPlane, the VTOL throttle controller from the
  throttle it hovers at (Q8); the telemetry port's baud rate in the serial ports step; a plane's AUTOTUNE on a switch of its own
  (RCx_OPTION 107), and Manual as a recovery mode only for a pilot who flies it.

## 0.8.1

- Install Firmware finds a board that is plugged in and runs ArduPilot without a connection, and without unplugging it: the board
  is asked to restart in its bootloader, and asked again until its bootloader answers (an armed vehicle refuses). A bootloader
  that misses the first question on USB is asked again.
- Install Firmware: writing a firmware over DFU found no board on macOS, whose USB names none of the chip's memories; it reads
  their names from the chip now.
- Connecting: when no vehicle is heard, the message says what came instead: nothing, a flight controller's text, bytes at the
  wrong baud rate, or MAVLink from no vehicle.
- The Actions tab's groups and buttons are chosen by the user, on Config's Actions tab page or with the gear on the tab's bar.

## 0.8.0

Kept in step with Mission Planner and ArduPilot's Methodic Configurator, as they were on 2026-12-13.

- Remote ID: an operator id of the EU or the UK is sent without its last three characters, its private key, which must never be
  broadcast (as Mission Planner does now).
- A QuadPlane's Q_FRAME_CLASS, Q_FRAME_TYPE and Q_TILT_TYPE ask for a reboot when they are written: ArduPlane builds the VTOL
  motors only as it starts, and a motor test drove the old frame until then.
- The wizard has a QuadPlane's steps, after Methodic Configurator's: the VTOL frame, its motors and ESCs (1000 to 2000 for DShot),
  their test, a 300 Hz loop rate, the first hover and the built-in VTOL Quicktune. They are numbered Q1 to Q7 among a plane's, and
  shown when Q_ENABLE is on, or when the wizard is told the plane takes off vertically.
- The wizard's Servo outputs step for a plane chooses each output's function and travel (ArduPilot's, or a safe 1400 to 1600),
  warns of a motor on two outputs, and, on a QuadPlane, sets which lift motors tilt and whether a single or dual motor frame is a
  tailsitter or a bicopter. Only what changes is written.
- The wizard shows a plane's RTL altitude before its first flight, and links the OSD Parameter Screen Editor on a multicopter's OSD
  step.
- Onboard OSD: showing a thing on a screen no longer downloads all the parameters again.

## 0.7.2

- Flight Data's messages show their severity as an icon (an error, a warning, information) instead of a word; the word is in
  its tooltip.
- The voice says why the motors won't arm in its own language: "Arm: RTL mode not armable" and the vehicle's other refusals to arm
  were read out in English.

## 0.7.1

- Flight Data's map has a legend of its lines and circles: the heading, the course, where the autopilot steers, the way to the next
  waypoint, a plane's turn, where the vehicle was sent and how far it can still fly. It lists only what is drawn, folds away, and can be
  turned off (Config, Application).
- Config's Planner page is called Application now.
- Onboard OSD: the thing the pointer is on in the picture is marked in the list of what is shown on the screen, and scrolled to.

## 0.7.0

- A setup wizard, in its own screen (Wizard, after Config): it takes a multicopter through the steps of ArduPilot's Methodic Configurator,
  and a helicopter, a plane or a rover through steps written in its manner from ArduPilot's guides. Each step says why it is done and
  why then, proposes values worked out from your vehicle (propellers, battery, speeds, rotor) beside the vehicle's own, opens the page
  where it is done, and links to the guides. Nothing is written until you press Write. The steps' texts are in English.

## 0.6.1

- The voice speaks German, Spanish, Italian, Polish, Portuguese and British English too. It speaks the app's language if it can, else
  English; another can be chosen beside it (Config, Planner, Spoken messages), and holds until the app's language is changed.

## 0.6.0

- Flight Deck speaks: the flight mode, arming, the next waypoint, the connection, a low battery, the vehicle's warnings and more, in a
  recorded voice that needs no network. It speaks English; to silence it, turn it off (Config, Planner, or "Turn the voice on or off" in
  the palette). Height, speed and their warnings are spoken when you ask for them there.
- The values under the HUD no longer move when the vehicle takes off and lands: Turn back in and the airspeed are not among them any more.
  The alarm still says when to turn back, and the map how far the vehicle can fly. A right click there adds the airspeed, or any other
  value.

## 0.5.0

- A list opens only from its field: a press beside it, or on its label, closes it and opens no other.
- Flight Modes: the channel of the mode switch can be chosen.
- Channel Actions, a new page of Setup: every channel of the radio, where its switch is now, and what it does.

## 0.4.0

- After the vehicle reboots, its telemetry comes back by itself: it is asked for again, and a USB, serial or TCP connection that closed
  is made again. If it does not come, Ask for the telemetry again (Flight Data, Actions) does it.
- Connecting: the dialog starts from what was used last, and asks only for what that kind of connection needs.
- Survey of a wall: walls that slope, quarries with benches, more lines at the foot, more pictures at the corners; it is planned with
  a camera as any survey is. Any survey can be flown with waypoints along its lines and no pictures.
- Terrain files for the vehicle's card are made from the heights Flight Deck knows, your own files of heights too (Config, Planner).

## 0.3.0

- Arming: a panel of Flight Data says in plain words why the vehicle doesn't arm, and opens the page that puts it right. A reason goes
  away once it is put right. It comes up by itself when the vehicle refuses to arm.
- Turn back in: while the vehicle flies, the HUD says how long it can stay out and still get home on its battery, with 20 % left
  (Config, Planner), and an alarm says when to turn back. The map shows how far it can still fly. It is an estimate, only as good as
  the battery's readings, and never takes control.
- Rehearse the mission (Flight Planner): the mission is flown in ArduPilot's simulator, with your vehicle's speeds, fence and wind of
  your choice. It says where it left the fence, came too low over the ground or would have hit it, left the mission or took longer
  than expected. Nothing is sent to your vehicle. It needs ArduPilot's simulator (Tools, Simulation), and checks the plan, not how
  your vehicle handles.

## 0.2.2

- Pages of Setup and Config scroll as a whole: dropdowns are no longer cut off in a box that is too small for them.

## 0.2.1

- Survey: what each picture shows is drawn on the map; lines along the longest side, lines skipped at each turn, a different start and
  end of the lines back, rounds of a spiral, curves, a wait at each waypoint, a landing at the end, two more ways to use a servo as the
  shutter; the camera is taken from one of its pictures. A picture's size, the time between pictures and the longest exposure are shown.
- SiK Radio: settings for usual MAVLink and for low latency, a random key, the RC failsafe, and what each setting can be, when the radio
  says it.
- Terminal: the lines sent before come back with the up and down arrows, and `+++` reaches a radio as it must.
- Battery Monitor 2 shows its pins. Initial Tune says what to set after the first flight.

## 0.2.0

New tools in the Flight Planner:

- **Landings:** the Patterns menu plans a fixed-wing or a VTOL landing. Click where it lands, then drag the approach or type its
  direction, altitude and glide slope.
- **Searches:** an expanding square, or sectors.
- **Structure scan:** rounds about a building, from the top down, with the camera towards it. Draw its outline as the survey polygon first.
- **Patterns and surveys can be changed** after they are in the mission, until Flight Deck is closed or the mission is read again.
- **The whole mission can be moved or rotated.**
- **Flight time and battery** are estimated, without wind and turns.
- **The fences are checked:** items whose way leaves a fence, crosses a zone to stay out of, or is too far or too high are marked.
- **Airspace** is shown from OpenAir files, which many countries publish, and the mission is checked against it.

The landings were flown by ArduPilot's simulated Plane and QuadPlane, not yet by a real aircraft.

## 0.1.5

- The keyboard shortcuts have a page of their own in Config, below Planner.

## 0.1.4

- MAVFtp: several files can be chosen (Ctrl or Shift and a click), a folder is deleted with what is in it, and a name is changed in the
  list. A transfer of more than half a minute no longer fails.
- The Setup pages are laid out as Mission Planner has them. Parameters it does not show on a page are folded away under it.
- The Setup and Config pages link to ArduPilot's guides, at the top.

## 0.1.3

- Flight Data starts with the HUD and PreFlight at the top left, Quick, Messages and Actions under them, and the map and Status on the
  right; the other panels are in the Window menu. A layout you have already is kept: "Reset Flight Data's layout" gives the new one.

## 0.1.2

- The Full Parameter List shows what a value stands for (1 Enabled) or its unit (1500 cm), after the value.
- Basic Tuning, Extended Tuning and GeoFence have their fields where Mission Planner has them, and MAVFtp has its tree of folders
  and its menu of the right mouse button.

## 0.1.1

- Flight Deck speaks 22 languages besides English: Polish, German, Italian, French, Ukrainian, Spanish, Portuguese, Dutch, Romanian, Hungarian, Czech, Slovak, Slovene, Croatian, Bosnian, Serbian (Cyrillic and Latin), Montenegrin, Macedonian, Chinese (simplified), Japanese and Korean.
  It starts in the computer's language; another is chosen in Config, Planner. The translations were made by a machine: please
  report what reads wrongly. ArduPilot's own words (the descriptions of the parameters, the vehicle's messages) stay in English.
- Putting parameters into a firmware file could spoil the file. If you made one with 0.1.0, make it again before you use it.

## 0.1.0

The first version with installers.

- Flight Data, Flight Planner, Setup, Config, the logs and the tools, as Mission Planner has them.
- Not yet flown with: tried with ArduPilot's simulated vehicles, and one flight controller on a desk.
- The installers are not signed: macOS and Windows ask before they open them.
