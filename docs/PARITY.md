# What Flight Deck lacks compared with Mission Planner

Compared on 2026-12-07: Flight Deck `c686ac9` with Mission Planner `adbcb309d`, both by reading their source, screen by screen.
Nothing was run for it. A sample of the important gaps was checked a second time; the rest was not, so check an entry
against the code before starting work on it.

**(H)** matters for ordinary flying or setup, **(M)** matters to some users, **(L)** is rarely used. What is done is taken out of the list. "Partly" means that some of it
exists.

## Flight Data

HUD:
- (M) Speed, height and heading tapes with their targets; crosstrack and turn rate; the time; values of the user's choice
- (L) Angle of attack and sideslip; "Russian" HUD; low speed in red; volts per cell

Actions:
- (M) Resume mission; loiter radius
- (M) Gimbal yaw lock and roll
- (M) Auxiliary functions: partly, by number; no list of names
- (M) Clear the track
- (M) Change altitude: partly, it stops a moving vehicle other than a plane. Change speed: partly, ground speed only. Take off: partly, not
  QuadPlane
- (L) Set home altitude, mass storage
- (L) Servo and relay: names, repeat, limits per output. Confirming a mode change in a failsafe

Values and tabs:
- (L) mAh per km
- (M) PreFlight: partly, no checks of the user's own on a value or a parameter
- (L) Transponder tab; choosing the tabs; Quick in a window of its own; playback keys

Map:
- (L) What the vehicle holds is read on connecting, not again when another ground station changes it
- (M) Heading, course, bearing, target and turn radius lines; where "Fly here" leads
- (M) Points of interest; set EKF origin here; set home here without typing the height
- (M) No-fly zones; wind and position read-out; pictures taken and their overlap
- (M) ADS-B: partly, no threat level, squawk or climb; no aircraft from the network; none sent to the vehicle
- (L) Airports, ships, obstacles the vehicle knows, moving base; map turning with the vehicle; track length; mission progress bar;
  radio range; take off and picture in the menu; icons per kind of vehicle

## Connecting and the application

- (M) **Installers and updates:** they are there, but no release was published yet, so no update was ever installed; not signed (R8c);
  macOS's updates are fetched by hand
- (M) Finding the port and speed; connecting by itself at the start; Bluetooth LE
- (M) Warning on disconnecting in flight; connection statistics; read-only mode; newer firmware notice
- (M) Waiting longer than 5 s for a slow vehicle; DTR and RTS of a serial port
- (M) Telemetry rates: partly, only "everything" and attitude. Choosing the log folder
- (L) mDNS; command line; raw log; HTTP and KML server; speed remembered per port; a component other than the autopilot
- (L) Keys F2 to F12 and those of the tabs; separate units of height and distance; simple and advanced layout; password; K-index
- (L) Antenna Tracker's and Blimp's mode names
- (M) Accessibility pass (R13)

## Flight Planner

Editing:
- (L) Taking the planned home from a file
- (M) Selecting several; distance, azimuth, gradient per row; UTM and MGRS; cursor read-out; feet
- (M) Waypoint and loiter radius; low altitude warning; raising all altitudes by a value
- (M) Verify height: partly, rewrites all items and their frames
- (M) Drawing: partly, no spline curves, loiter circles or jumps; a ROI has no pin
- (L) Spline by default, fast write, write by MAVFTP, stopping a transfer, tracker home, waypoints as text, spline circle, circle survey

Fences and polygons:
- (M) Fence and rally files; inserting a corner, changing inclusion and exclusion
- (L) Fence return point, growing a polygon, polygon of the waypoints

Survey:
- (L) Saving cameras of the user's own by name
- (M) Editing a survey made before; cross grid; corridor; start corner; speed; splitting; heading hold; other triggers; lead-in
- (L) Spiral, camera turned, façades, simple grid

Files and terrain:
- (M) The ground's heights for Rover and Sub: their simulators got none from Flight Deck (why is not known)
- (M) QGroundControl `.plan`; load and append; KML heights and points; SHP in other coordinates; KML as a layer of the map
- (M) Elevation of the user's own (GeoTIFF, DTED)
- (L) DXF in UTM, network KML, SRTM3, axes of the elevation graph, terrain files for the card
- (L) Geotagging: shutter delay, the pictures on the map, KML, the second GPS

Maps:
- (M) WMS and WMTS layers by choice; imagery of the user's own (GeoTIFF, tiles); going to a place by its name, home, the mission
- (L) Rotation, map choice on the screen, more providers, zoom over 19, coordinate grid, airports, emptying the cache

## Setup and Config

- (M) **Compass:** priority list
- (M) **Battery Monitor:** board presets, refresh after enabling
- (M) **Parameters:** "needs a reboot" after writing, ready-made frame files, restore in the right order;
  (L) commit, editing a file without a vehicle, ENABLE written last
- **RTK:** u-blox bases are there, but were never tried with one; (M) changing a u-blox's speed, Septentrio and Unicore bases, base status; (L) UDP, recording, message choice
- **DroneCAN:** a node's firmware is replaced from a file, but that was never tried with a node; (M) finding the firmware online, inspector, SLCAN adapters, nodes' messages; (L) node parameter files, passthrough,
  statistics, node ids
- (M) **Firmware:** bootloader update, DFU; (L) AP_Periph and other files
- (M) **Motor Test:** all and in sequence, motor numbers and directions; (L) Rover's motor count
- (M) **Radio:** Spektrum bind; (L) reverse boxes
- (M) **Serial Ports:** hardware names of the ports; (L) recommended speeds
- (M) **FailSafe:** live values
- (M) **Tuning:** roll and pitch together, sliders of Basic Tuning; (L) warnings, refreshing one page
- (M) **SiK Radio:** firmware, encryption key; (L) lists, through the autopilot, files, presets, RSSI graph
- (M) **Onboard OSD:** parameter screens 5 and 6; (L) copying screens, telemetry button
- (M) QNH and barometer height
- (M) **Antenna Tracker:** trimming while tracking; (L) finding by signal, servo test
- (L) **Remote ID:** its state on the map. It is there, but was never tried with a transmitter
- (L) Gimbal and parachute output pickers, live rangefinder, CAN GPS table, batch logging on FFT Setup, heli sections, MAVFtp checksums
  and drag and drop, ADSB identification buttons, ESP8266 reset

## Logs

- (M) The ready-made graphs that need functions Flight Deck has not (87 ways of drawing one: the expected magnetic field, distance home)
- (M) Spectrogram; FFT options; compass fit from a log; ArduPilot's own log analysis; more functions in expressions
- (M) Parameters and waypoints out of a log; log map with several tracks and clicking; field descriptions; library of logs; graph axes
- (M) Anonymizing a log
- (L) Text `.log` files; GPX; whole tlog to CSV or text; several files; files inside logs; sorting, splitting; DashWare; one table of all

## Tools

- (L) **Send on:** starting by itself with the app
- (M) **Proximity** view, **3D map**, **moving base**
- (M) **GPS passthrough** (u-center)
- (M) **Warnings:** other comparisons, several conditions, repeating, colours
- (M) **Inspector:** graph of a field, what is sent. **Sensors:** graphs, recording, EKF flags
- (M) **Signing:** saved keys. **Cursor on Target:** names, kinds, intervals
- (L) NMEA sentences and rates, MicroDrone, support proxy entry, follow rate, register read, APJ tool, DFU mode, variometer, generator

## Left out by decision

Secure and ESC calibration pages, the joystick, more of simulation (ArduPilot's `sim_vehicle.py` is used, over UDP) and more of maps
downloaded ahead, Standard and Advanced Params, Install Firmware Legacy and Script REPL (the user); Python scripts, plugins, translations, themes, spoken alerts, HIL, AVR and APM2,
tlog thumbnails, Dowding, Dronelogbook, MAVFTP as a drive (R4, R10, R11); Google and Bing maps (R39); firmware before 4.4 (R1a); the
dropped tools of the testing screen (D19). After parity (R4a): video, several vehicles and swarms, Lua scripting.

## Not compared in full

Initial Tune, Bluetooth, PX4Flow, Terminal, the inside of the SiK tool, the second battery monitor; the calculations of the
survey; whether Mission Planner's installer ships FaceMap, Simple Grid and Terrain Maker.
