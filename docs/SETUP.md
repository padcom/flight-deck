# Setup and Config for Mission Planner users

ArduPilot's guides show Mission Planner. Flight Deck's Setup and Config pages have the same names (in English), the same order and,
since 0.1.4, their fields where Mission Planner has them, so you can follow a guide on the page it describes. In the app, each of
these pages but the Full Parameter List links to its guide at the top.

## What's different

- **A changed field is written when you press Write.** Mission Planner writes most fields as soon as you change them. Here the change is a
  draft; Write sends the drafts to the vehicle and reads them back.
- **Download the parameters first.** Most pages need them; the button is at the left, above the list of pages.
- **Parameters Mission Planner doesn't show** on a page are under it, folded away as "All parameters".
- **The Full Parameter List** has a design of its own.
- **Setup begins with Before First Use**, once a vehicle is connected: what that kind of vehicle needs before it can arm, and whether it
  is done. The pages it opens are the same ones as in the list.
- **Motor Test** shows the motors from above, and each test asks first unless you say that the propellers are off.
- **Advanced** opens the tools on the Tools and Logs screens.
- **ADSB** has no fields for the flight identification and the aircraft registration.
- **Not here:** ESC calibration, Secure, Standard and Advanced Params, Install Firmware Legacy and Script REPL. Use Mission Planner
  for those ([the whole comparison](PARITY.md)).

## Setup

| Page | ArduPilot's guide |
|---|---|
| Before First Use (Flight Deck's own) | [Pre-arm safety checks](https://ardupilot.org/copter/docs/common-prearm-safety-checks.html) |
| Install Firmware | [Loading the firmware](https://ardupilot.org/copter/docs/common-loading-firmware-onto-pixhawk.html) |
| Mandatory Hardware | [Mandatory hardware configuration](https://ardupilot.org/copter/docs/configuring-hardware.html) |
| Heli Setup | [Traditional helicopters](https://ardupilot.org/copter/docs/traditional-helicopter-configuration.html) |
| Frame Type | [Frame class and type](https://ardupilot.org/copter/docs/frame-type-configuration.html) |
| Accel Calibration | [Accelerometer calibration](https://ardupilot.org/copter/docs/common-accelerometer-calibration.html) |
| Compass | [Compass calibration](https://ardupilot.org/copter/docs/common-compass-calibration-in-mission-planner.html) |
| Radio Calibration | [Radio control calibration](https://ardupilot.org/copter/docs/common-radio-control-calibration.html) |
| Servo Output | [Autopilot output functions](https://ardupilot.org/copter/docs/common-rcoutput-mapping.html) |
| Serial Ports | [Serial port configuration](https://ardupilot.org/copter/docs/common-serial-options.html) |
| Flight Modes | [Flight modes](https://ardupilot.org/copter/docs/flight-modes.html), [Plane](https://ardupilot.org/plane/docs/flight-modes.html), [Rover](https://ardupilot.org/rover/docs/rover-control-modes.html) |
| Channel Actions (Flight Deck's own) | [Auxiliary functions](https://ardupilot.org/copter/docs/common-auxiliary-functions.html) |
| FailSafe | [Failsafes](https://ardupilot.org/copter/docs/failsafe-landing-page.html), [Plane](https://ardupilot.org/plane/docs/apms-failsafe-function.html), [Rover](https://ardupilot.org/rover/docs/rover-failsafes.html) |
| Initial Tune Parameter | [Setting the aircraft up for tuning](https://ardupilot.org/copter/docs/setting-up-for-tuning.html) |
| ADSB | [ADS-B](https://ardupilot.org/copter/docs/common-ads-b-receiver.html) |
| Optional Hardware | [Peripheral hardware](https://ardupilot.org/copter/docs/common-optional-hardware.html) |
| RTK/GPS Inject | [RTK GPS correction](https://ardupilot.org/copter/docs/common-rtk-correction.html) |
| CubeID Update | [Remote ID](https://ardupilot.org/copter/docs/common-remoteid.html) |
| Sik Radio | [Configuring a telemetry radio](https://ardupilot.org/copter/docs/common-configuring-a-telemetry-radio-using-mission-planner.html) |
| CAN GPS Order | [CAN bus setup](https://ardupilot.org/copter/docs/common-canbus-setup-advanced.html) |
| Battery Monitor, Battery Monitor 2 | [Power module configuration](https://ardupilot.org/copter/docs/common-power-module-configuration-in-mission-planner.html) |
| DroneCAN/UAVCAN | [DroneCAN setup](https://ardupilot.org/copter/docs/common-uavcan-setup-advanced.html) |
| Compass/Motor Calib | [Advanced compass setup (CompassMot)](https://ardupilot.org/copter/docs/common-compass-setup-advanced.html) |
| Range Finder | [Rangefinders](https://ardupilot.org/copter/docs/common-rangefinder-landingpage.html) |
| Airspeed | [Using an airspeed sensor](https://ardupilot.org/plane/docs/airspeed.html) |
| PX4Flow | [PX4FLOW](https://ardupilot.org/copter/docs/common-px4flow-overview.html) |
| Optical Flow | [Optical flow testing and setup](https://ardupilot.org/copter/docs/common-optical-flow-sensor-setup.html) |
| OSD | [On-screen displays](https://ardupilot.org/copter/docs/common-osd-overview.html) |
| Camera Gimbal | [Cameras and gimbals](https://ardupilot.org/copter/docs/common-cameras-and-gimbals.html) |
| Antenna tracker | [AntennaTracker](https://ardupilot.org/antennatracker/index.html) |
| Motor Test | [ESCs and motors](https://ardupilot.org/copter/docs/connect-escs-and-motors.html), [Rover](https://ardupilot.org/rover/docs/rover-motor-and-servo-configuration.html) |
| Bluetooth Setup | [Bluetooth telemetry](https://ardupilot.org/copter/docs/common-mission-planner-bluetooth-connectivity.html) |
| Parachute | [Parachutes](https://ardupilot.org/copter/docs/common-parachute.html) |
| ESP8266 Setup | [ESP8266 Wi-Fi telemetry](https://ardupilot.org/copter/docs/common-esp8266-telemetry.html) |
| Antenna Tracker | [Antenna tracking](https://ardupilot.org/copter/docs/common-antenna-tracking.html) |
| FFT Setup | [Measuring vibration with the batch sampler](https://ardupilot.org/copter/docs/common-imu-batchsampling.html) |
| Advanced | [Other Mission Planner features](https://ardupilot.org/planner/docs/other-mission-planner-features.html) |

HW ID and Terminal have no guide.

## Config

| Page | ArduPilot's guide |
|---|---|
| GeoFence | [Geofences](https://ardupilot.org/copter/docs/common-geofencing-landing-page.html) |
| Basic Tuning (Copter) | [Basic tuning](https://ardupilot.org/copter/docs/basic-tuning.html) |
| Extended Tuning (Copter) | [Tuning](https://ardupilot.org/copter/docs/tuning.html) |
| Basic Tuning (Plane) | [Tuning quick start](https://ardupilot.org/plane/docs/tuning-quickstart.html) |
| QP Extended Tuning | [QuadPlane VTOL tuning](https://ardupilot.org/plane/docs/quadplane-vtol-tuning.html) |
| Basic Tuning (Rover) | [Steering rate tuning](https://ardupilot.org/rover/docs/rover-tuning-steering-rate.html) |
| Extended Tuning (antenna tracker) | [AntennaTracker](https://ardupilot.org/antennatracker/index.html) |
| Onboard OSD | [On-screen displays](https://ardupilot.org/copter/docs/common-osd-overview.html) |
| Full Parameter List | [Copter's parameters](https://ardupilot.org/copter/docs/parameters.html), [Plane's](https://ardupilot.org/plane/docs/parameters.html), [Rover's](https://ardupilot.org/rover/docs/parameters.html), [Sub's](https://ardupilot.org/sub/docs/parameters.html) |

Most links lead to Copter's guides; the pages about hardware are the same for every vehicle.
