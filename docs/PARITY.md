# What Flight Deck lacks compared with Mission Planner

Compared on 2026-12-07: Flight Deck `c686ac9` with Mission Planner `adbcb309d`, both by reading their source, screen by screen.
Nothing was run for it. The bugs and a sample of the important gaps were checked a second time; the rest were not, so check an entry
against the code before starting work on it.

**(H)** matters for ordinary flying or setup, **(M)** matters to some users, **(L)** is rarely used. "Partly" means that some of it
exists.

## Bugs found on the way

1. **Mission "Set home" is reversed.** "The place given here" sends param1 = 1, which Copter takes as "where the vehicle is now", and
   the other way round (`packages/mission/src/catalog.ts`, `HOME_FROM`; ArduCopter `mode_auto.cpp`, `do_set_home`). RTL may go to the
   wrong place.
2. **GCS failsafe never works over a normal link.** Flight Deck sends as system 254; ArduPilot only counts heartbeats of
   `MAV_GCS_SYSID` (255 by default), and does nothing if it never heard one.
3. **Home is unknown after connecting late.** Flight Deck never asks for `HOME_POSITION`, which Copter does not stream.
4. **Fences and rally points can't be cleared on the vehicle**: an empty upload is always refused (`packages/vehicle/src/mission.ts`,
   `checkItems`). Nor can a mission.
5. **Mission "Wait" does not stop the vehicle**: it is CONDITION_DELAY, not NAV_DELAY.
6. **Mission "Camera control" can't take a picture**: the shutter is its fifth parameter, which is not offered.
7. **A fence circle around home is lost** when a fence with one is read and written back.
8. **Cursor on Target height is off by the geoid**: the height above the sea is sent as the height above the ellipsoid.

## Flight Data

HUD:
- (H) Messages, failsafe and "safety on" on the HUD; severe messages are only listed in a tab
- (H) Sensor health alarms (bad compass, GPS, AHRS, no RC receiver, fence breach)
- (H) Ready to arm or not, and what fails
- (H) Battery volts and amps, low and critical colours, the second battery, volts per cell
- (H) GPS fix state, GPS 2
- (M) Link quality and time; airspeed, climb rate, distance to the waypoint (H for Plane)
- (M) Roll scale; speed, height and heading tapes with their targets; crosstrack and turn rate
- (M) EKF and vibration lamps; values of the user's choice on the HUD
- (L) Angle of attack and sideslip; "Russian" HUD; low speed in red

Actions:
- (H) Fly here: partly, the vehicle must be armed and in GUIDED already
- (M) Safety switch; force arm; resume mission; abort landing; loiter radius
- (M) Mount mode, yaw lock, retract, neutral; start and stop recording; gimbal roll
- (M) Parachute release, terminate flight, engine start and stop, battery reset
- (M) Auxiliary functions tab (low, middle, high)
- (M) Clear the track
- (M) Change altitude: partly, it stops a moving vehicle. Change speed: partly, ground speed up to 30 m/s. Take off: partly, not QuadPlane
- (L) Set home altitude, message to the vehicle's log, set the clock, format the card, mass storage, high latency, jump to tag
- (L) Servo and relay: names, repeat, limits per output. Confirming a mode change in a failsafe

Values and tabs:
- (H) Many values of Status, Quick and Tuning: the PID controllers' (live tuning), radio signal, named values, batteries 3 to 9 and cells,
  ESC 5 to 16, outputs 17 to 32, more rangefinders, IMU 2 and 3, EFI, generator, mAh per km, time since arming, EKF flags, fence
- (M) PreFlight: partly, no checks of the user's own on a value or a parameter
- (L) Transponder tab; choosing the tabs; Quick in a window of its own; playback keys

Map:
- (H) What the vehicle holds: partly, the map shows the Flight Planner's items; fence and rally are never read by themselves
- (M) Heading, course, bearing, target and turn radius lines; where "Fly here" leads
- (M) Points of interest; set EKF origin here; set home here without typing the height
- (M) No-fly zones; wind and position read-out; pictures taken and their overlap
- (M) ADS-B: partly, no threat level, squawk or climb; no aircraft from the network; none sent to the vehicle
- (L) Airports, ships, obstacles the vehicle knows, moving base; map turning with the vehicle; track length; mission progress bar;
  radio range; take off and picture in the menu; icons per kind of vehicle

## Connecting and the application

- (H) Packages, installers, updates and a change log: none yet (R1, R8b)
- (M) Finding the port and speed; connecting by itself at the start; Bluetooth LE
- (M) Warning on disconnecting in flight; connection statistics; read-only mode; newer firmware notice
- (M) Waiting longer than 5 s for a slow vehicle; DTR and RTS of a serial port
- (M) Telemetry rates: partly, only "everything" and attitude. Choosing the log folder
- (L) mDNS; command line; raw log; HTTP and KML server; speed remembered per port; a component other than the autopilot
- (L) Keys F2 to F12 and those of the tabs; separate units of height and distance; simple and advanced layout; password; K-index
- (L) Antenna Tracker's and Blimp's mode names
- (M) Accessibility pass (R13)

## Flight Planner

Commands and items:
- (H) Mission commands: partly, 17 for every vehicle, where Mission Planner has 50 for Copter, 54 for Plane, 42 for Rover
  - Flying: NAV_DELAY, GUIDED_ENABLE, PAYLOAD_PLACE, ARC_WAYPOINT, ATTITUDE_TIME, SCRIPT_TIME, script message
  - Conditions and jumps: CONDITION_YAW, CONDITION_DISTANCE, tags, DO_LAND_START, DO_RETURN_PATH_START, resume distance
  - Pointing and cameras: ROI location and none, mount and gimbal control, picture, video, zoom, focus, source
  - Devices: gripper, winch, sprayer, parachute, engine, auxiliary function, repeat servo and relay, guided limits
  - Plane, VTOL, Rover: LOITER_TO_ALT, CONTINUE_AND_CHANGE_ALT, VTOL take off, land and transition, ALTITUDE_WAIT, fence and autotune
    enable, inverted, yaw and speed, reverse; take-off pitch, abort height, radii
- (M) Any command by its number

Editing:
- (H) A planned home without a vehicle
- (H) A default altitude mode (above home, sea, terrain) for new items
- (H) Right-click tools at a place: insert, spline, loiter, jump, RTL, land, take off, ROI, delete
- (M) Selecting several; distance, azimuth, gradient per row; UTM and MGRS; cursor read-out; feet
- (M) Waypoint and loiter radius; low altitude warning; raising all altitudes by a value
- (M) Verify height: partly, rewrites all items and their frames
- (M) Drawing: partly, no spline curves, loiter circles or jumps; a ROI has no pin
- (L) Spline by default, fast write, write by MAVFTP, stopping a transfer, tracker home, waypoints as text, spline circle, circle survey

Fences and polygons:
- (M) Fence and rally files; fence circle around home; inserting a corner, changing inclusion and exclusion
- (L) Fence return point, growing a polygon, polygon of the waypoints

Survey:
- (H) Preview and figures (area, distance, strips, pictures, resolution, time)
- (H) Camera library
- (M) Editing a survey made before; cross grid; corridor; start corner; speed; splitting; heading hold; other triggers; lead-in
- (L) Spiral, camera turned, façades, simple grid

Files and terrain:
- (H) Answering the vehicle's terrain requests: without it, terrain following needs the data on the card
- (M) QGroundControl `.plan`; load and append; KML heights and points; SHP in other coordinates; KML as a layer of the map
- (M) Elevation of the user's own (GeoTIFF, DTED)
- (L) DXF in UTM, network KML, SRTM3, axes of the elevation graph, terrain files for the card
- (M; H for mapping) Geotagging of pictures (Geo Reference Images)

Maps:
- (H) Maps for the field: partly, downloading ahead only with the user's own map address
- (M) WMS and WMTS layers by choice; imagery of the user's own (GeoTIFF, tiles); going to a place by its name, home, the mission
- (L) Rotation, map choice on the screen, more providers, zoom over 19, coordinate grid, airports, emptying the cache

## Setup and Config

- (H) **Compass:** calibration from a known heading (large vehicles); (M) priority list
- (H) **Battery Monitor:** calibration from a measured voltage and current; (M) power module and board presets, refresh after enabling
- (H) **Parameters:** reset all to default; (M) "needs a reboot" after writing, ready-made frame files, restore in the right order;
  (L) commit, editing a file without a vehicle, ENABLE written last
- (H) **RTK:** u-blox survey-in and saved bases; (M) Septentrio and Unicore bases, base status; (L) UDP, recording, message choice
- (H) **DroneCAN:** firmware of nodes; (M) inspector, SLCAN adapters, nodes' messages; (L) node parameter files, passthrough,
  statistics, node ids
- (H) **Joystick:** functions of buttons; (M) channels 9 to 18, working without the window in front, MANUAL_CONTROL (H for Sub);
  (L) choosing one, detection, elevons, hats, files
- (M) **Firmware:** bootloader update, DFU; (L) AP_Periph and other files
- (M) **Motor Test:** all and in sequence, motor numbers and directions; (L) Rover's motor count
- (M) **Radio:** Spektrum bind; (L) reverse boxes
- (M) **Serial Ports:** hardware names of the ports; (L) recommended speeds
- (M) **FailSafe:** live values
- (M) **Tuning:** roll and pitch together, sliders of Basic Tuning; (L) warnings, refreshing one page
- (M) **SiK Radio:** firmware, encryption key; (L) lists, through the autopilot, files, presets, RSSI graph
- (M) **Onboard OSD:** parameter screens 5 and 6; (L) copying screens, telemetry button
- (M) **Force accelerometer and compass calibration**; QNH and barometer height
- (M) **Antenna Tracker:** trimming while tracking; (L) finding by signal, servo test
- (H where required) **Remote ID:** operator, self id, arm status
- (L) Gimbal and parachute output pickers, live rangefinder, CAN GPS table, batch logging on FFT Setup, heli sections, MAVFtp checksums
  and drag and drop, ADSB identification buttons, ESP8266 reset

## Logs

- (H) Ready-made graphs (Mission Planner has about 300)
- (H) Modes, errors and messages on the graph; what an error or event means
- (H) Downloading several logs at once
- (H for tuning) FFT of batch-sampled IMU data
- (M) Spectrogram; FFT options; compass fit from a log; ArduPilot's own log analysis; more functions in expressions
- (M) Parameters and waypoints out of a log; log map with several tracks and clicking; field descriptions; library of logs; graph axes
- (M) Anonymizing a log
- (L) Text `.log` files; GPX; whole tlog to CSV or text; several files; files inside logs; sorting, splitting; DashWare; one table of all

## Simulation

- (H) Getting ArduPilot's simulator by download (Mission Planner has none for macOS either)
- (H) Choosing the vehicle; its default parameters; settings remembered
- (M) Home on the map, heading, more options, wiping

## Tools

- (M; H with a second ground station) **Send on:** a TCP server, reconnecting, remembering
- (M) **Proximity** view, **3D map**, **moving base**
- (M) **GPS passthrough** (u-center)
- (M) **Warnings:** other comparisons, several conditions, repeating, colours
- (M) **Inspector:** graph of a field, what is sent. **Sensors:** graphs, recording, EKF flags
- (M) **Signing:** saved keys. **Cursor on Target:** names, kinds, intervals
- (L) NMEA sentences and rates, MicroDrone, support proxy entry, follow rate, register read, APJ tool, DFU mode, variometer, generator

## Left out by decision

Secure and ESC calibration pages (the user); Python scripts, plugins, translations, themes, spoken alerts, HIL, AVR and APM2,
tlog thumbnails, Dowding, Dronelogbook, MAVFTP as a drive (R4, R10, R11); Google and Bing maps (R39); firmware before 4.4 (R1a); the
dropped tools of the testing screen (D19). After parity (R4a): video, several vehicles and swarms, Lua scripting.

## Not compared in full

Initial Tune, Bluetooth, PX4Flow, Terminal, the inside of the SiK tool, the second battery monitor; the calculations of the
survey; whether Mission Planner's installer ships FaceMap, Simple Grid and Terrain Maker.
