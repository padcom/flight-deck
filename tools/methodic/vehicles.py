#!/usr/bin/env python3
"""Writes the wizard's steps for planes, rovers and helicopters (apps/ui/src/wizard/{plane,rover,heli}.json).

  python3 tools/methodic/vehicles.py [<directory of apm.pdef.xml files: ArduPlane.xml, Rover.xml, ArduCopter.xml>]

Methodic Configurator's steps for these vehicles are still mostly copies of the multicopter's, so these are written here, in its
manner, from ArduPilot's own setup and tuning guides (each step links the pages it is from). Given ArduPilot's parameter
definitions (Tools/autotest/param_metadata/param_parse.py writes them), it checks that every parameter named is one of them.
A value that has to be worked out is None: apps/ui/src/wizard/values.ts does that, by the step's rule.
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).parents[2]
PLANE = 'https://ardupilot.org/plane/docs/'
ROVER = 'https://ardupilot.org/rover/docs/'
COPTER = 'https://ardupilot.org/copter/docs/'


def step(key, title, why, now, need=100, note='', links=(), changes=(), params=(), pages=(), rule='', before='', when='',
         assistant=''):
    return {
        'key': key, 'title': title, 'why': why, 'now': now, 'need': need, 'note': note, 'before': before, 'when': when,
        'assistant': assistant,
        'links': [{'text': text, 'url': url} for text, url in links],
        'changes': [{'name': name, 'value': value, 'reason': reason} for name, value, reason in changes],
        'params': sorted(set(params) | {name for name, _, _ in changes}), 'pages': list(pages), 'rule': rule,
    }


def common(docs):
    """The steps every vehicle begins with: the sensors, the radio, the ports and the battery."""
    return [
        step('accelerometer', 'Board orientation and accelerometer calibration',
             'The flight controller has to know how it is mounted, and where level is, before anything it measures can be trusted.',
             'Every later step, and every test, relies on the vehicle knowing its attitude.',
             params=['AHRS_ORIENTATION', 'INS_ACCOFFS_X', 'INS_ACCOFFS_Y', 'INS_ACCOFFS_Z'], pages=['setup.accel-calibration'],
             links=[('Accelerometer calibration', f'{docs}common-accelerometer-calibration.html')]),
        step('compass', 'Compass calibration',
             'A calibrated compass gives the heading the vehicle navigates by.',
             'It is done with all the parts mounted, as they change what the compass measures.',
             need=90, params=['COMPASS_USE', 'COMPASS_ORIENT', 'COMPASS_AUTO_ROT'], pages=['setup.compass'],
             links=[('Compass calibration', f'{docs}common-compass-calibration-in-mission-planner.html')]),
        step('radio', 'Radio calibration',
             'The flight controller has to know each stick\'s ends and middle to read the pilot right.',
             'The flight modes, the failsafes and every test that follows use the radio.',
             params=['RCMAP_ROLL', 'RCMAP_PITCH', 'RCMAP_THROTTLE', 'RCMAP_YAW', 'RC1_MIN', 'RC1_MAX', 'RC1_TRIM'],
             pages=['setup.radio-calibration'], links=[('Radio control calibration', f'{docs}common-radio-control-calibration.html')]),
        step('ports', 'Serial ports: telemetry and GNSS',
             'Each serial port has to be told what is connected to it: a telemetry radio, a GNSS receiver, ESC telemetry.',
             'The GNSS receiver is needed for every mode that holds a position, and telemetry for the ground station.',
             need=90, params=['SERIAL1_PROTOCOL', 'SERIAL2_PROTOCOL', 'SERIAL3_PROTOCOL', 'SERIAL4_PROTOCOL', 'SERIAL1_BAUD',
                               'SERIAL2_BAUD', 'SERIAL3_BAUD', 'SERIAL4_BAUD', 'GPS1_TYPE'],
             note='Check the telemetry port\'s baud rate: it has to be the radio\'s.',
             pages=['setup.serial-ports'], links=[('Serial port options', f'{docs}common-serial-options.html'),
                                                  ('Telemetry', f'{docs}common-telemetry-landingpage.html')]),
        step('battery_monitor', 'Battery monitor',
             'The flight controller measures the battery\'s voltage and current through the power module.',
             'The battery\'s failsafes, in the next step, need these measurements.',
             params=['BATT_MONITOR', 'BATT_VOLT_PIN', 'BATT_CURR_PIN', 'BATT_VOLT_MULT', 'BATT_AMP_PERVLT'],
             pages=['setup.battery-monitor'], links=[('Power modules', f'{docs}common-powermodule-landingpage.html')]),
    ]


def battery(docs, more=()):
    return step(
        'battery', 'Battery voltages and capacity',
        'The vehicle has to know when the battery runs low, to come back or stop before it is damaged or the vehicle is lost.',
        'The battery monitor measures it now, and the failsafes act on these values.',
        rule='battery', pages=['setup.battery-monitor'], links=[('Power modules', f'{docs}common-powermodule-landingpage.html')],
        changes=[
            ('BATT_ARM_VOLT', None, 'Worked out from the battery\'s cells and chemistry: no arming on a battery that is not full'),
            ('BATT_LOW_VOLT', None, 'Worked out from the battery\'s cells and chemistry'),
            ('BATT_CRT_VOLT', None, 'Worked out from the battery\'s cells and chemistry'),
            ('BATT_CAPACITY', None, 'The battery\'s capacity'),
            *more,
        ])


def rangefinder(docs, more=(), note=''):
    """The optional rangefinder step, after Methodic Configurator's 62_range_finder."""
    return step('rangefinder', 'Rangefinder', 'A rangefinder measures the distance to the ground or to obstacles.',
                'The sensors and the vehicle are set up; the controllers that use it come next.', need=0,
                params=['RNGFND1_TYPE', 'RNGFND1_ORIENT', 'RNGFND1_MIN', 'RNGFND1_MAX', *more], pages=['setup.range-finder'],
                note=note or 'Only with a rangefinder. Its type is read only as the vehicle starts: reboot after changing it.',
                links=[('Rangefinders', f'{docs}common-rangefinder-landingpage.html')])


QUADPLANE = 'https://ardupilot.org/plane/docs/'
DSHOT_NOTE = 'With DShot ESCs (Q_M_PWM_TYPE 4 to 7) the range is by definition 1000 to 2000.'


def vtol(key, title, why, now, **more):
    """A step only a QuadPlane has (Q_ENABLE on), after Methodic Configurator's QuadPlane steps."""
    return step(key, title, why, now, when='quadplane', **more)


VTOL_FRAME = [
    vtol('vtol_frame', 'VTOL frame',
         'A QuadPlane\'s lift motors are set up as a multicopter\'s: the firmware has to know their frame, and whether they tilt '
         'or the plane sits on its tail.',
         'Before the outputs are chosen, and the motors tested: ArduPlane builds the motors and the tilt only as it starts.',
         changes=[('Q_ENABLE', 1, 'A QuadPlane, a VTOL plane: reboot, and read the parameters again for the Q_ ones')],
         params=['Q_FRAME_CLASS', 'Q_FRAME_TYPE', 'Q_TILT_ENABLE', 'Q_TILT_TYPE', 'Q_TILT_MASK', 'Q_TAILSIT_ENABLE'],
         note='Q_FRAME_CLASS, Q_FRAME_TYPE and Q_TILT_TYPE are read only as the vehicle starts: reboot after changing them. '
              'Q_TILT_ENABLE and Q_TAILSIT_ENABLE are never both on: ArduPlane does not start then.',
         links=[('QuadPlane frame setup', f'{QUADPLANE}quadplane-frame-setup.html'),
                ('Tilt-rotors', f'{QUADPLANE}guide-tilt-rotor-plane.html'), ('Tailsitters', f'{QUADPLANE}guide-tailsitter.html')]),
]

VTOL_SETUP = [
    vtol('vtol_motors', 'VTOL motors and ESCs',
         'The lift motors\' ESCs have to be told how they are driven, and from which throttle the motors turn.',
         'Before the motor test, which uses them.', rule='quadMotors',
         changes=[('Q_M_PWM_MIN', None, DSHOT_NOTE), ('Q_M_PWM_MAX', None, DSHOT_NOTE)],
         params=['Q_M_PWM_TYPE', 'Q_M_SPIN_ARM', 'Q_M_SPIN_MIN', 'Q_M_SPIN_MAX', 'Q_M_THST_EXPO', 'BRD_IO_DSHOT'],
         note='Q_M_PWM_TYPE is read only as the vehicle starts. With PWM ESCs, calibrate them as a multicopter\'s.',
         links=[('QuadPlane ESC calibration', f'{QUADPLANE}quadplane-esc-calibration.html'),
                ('DShot ESCs', f'{QUADPLANE}common-dshot-escs.html')]),
    vtol('vtol_motor_test', 'VTOL motor test',
         'Each lift motor has to be where the firmware thinks it is, and turn the right way.',
         'After the frame and the ESCs, before the first hover. Take the propellers off.',
         params=['Q_M_SPIN_ARM', 'Q_M_SPIN_MIN'], pages=['setup.motor-test'],
         note='Test the motors one by one, in the order the motor test gives (A, B, C…), and check each one\'s direction.',
         links=[('QuadPlane frame setup', f'{QUADPLANE}quadplane-frame-setup.html')]),
    vtol('vtol_loop_rate', 'Loop rate',
         'Hovering needs the attitude to be controlled faster than a plane needs it.',
         'Before the first hover.',
         changes=[('SCHED_LOOP_RATE', 300, 'VTOL needs at least 100 Hz for correct operation')],
         note='SCHED_LOOP_RATE is read only as the vehicle starts. On a slow (F4) flight controller 200 may be the most it does.',
         links=[('QuadPlane parameters', f'{QUADPLANE}quadplane-parameters.html')]),
]

VTOL_FLIGHTS = [
    vtol('vtol_first_hover', 'First hover',
         'The first hover shows that the lift motors hold the plane level, and learns the throttle it hovers at.',
         'Before any transition to forward flight.',
         params=['Q_M_THST_HOVER', 'Q_ASSIST_SPEED', 'Q_RTL_MODE', 'Q_RTL_ALT'], pages=['setup.flight-modes'],
         note='Take off in QSTABILIZE or QHOVER and hover low, a few minutes. Q_M_THST_HOVER is learned as it hovers. '
              'Q_ASSIST_SPEED (a little above the stall speed) lets the lift motors help when the plane flies too slowly.',
         links=[('QuadPlane flight modes', f'{QUADPLANE}quadplane-flight-modes.html'),
                ('Assisted fixed-wing flight', f'{QUADPLANE}assisted-fixed-wing-flight.html')]),
]

VTOL_TUNING = [
    vtol('vtol_quicktune_setup', 'VTOL Quicktune setup',
         'The built-in VTOL Quicktune safely finds good gains for hovering.',
         'Before the fixed-wing tuning: a QuadPlane takes off and lands on these gains.',
         changes=[('QWIK_ENABLE', 1, 'Use the built-in VTOL Quicktune to estimate good PID starting values')],
         params=['QWIK_AXES', 'QWIK_AUTO_SAVE', 'QWIK_DOUBLE_TIME', 'QWIK_OSC_SMAX', 'RC7_OPTION'], pages=['setup.channel-actions'],
         note='Put QuickTune (181) on a switch of the transmitter. If the vehicle has the VTOL Quicktune Lua script, set its '
              'QUIK_ENABLE to 0: the two must not run at once.',
         links=[('VTOL Quicktune', f'{QUADPLANE}quicktune.html')]),
    vtol('vtol_quicktune', 'VTOL Quicktune flight', 'The gains are found while the plane hovers.',
         'After the setup, on a calm day.',
         params=['Q_A_RAT_RLL_P', 'Q_A_RAT_RLL_I', 'Q_A_RAT_RLL_D', 'Q_A_RAT_PIT_P', 'Q_A_RAT_PIT_I', 'Q_A_RAT_PIT_D',
                 'Q_A_RAT_YAW_P', 'Q_A_RAT_YAW_I'],
         note='Hover in QLOITER or QHOVER and switch QuickTune on. It tunes roll, pitch and yaw in turn; with the switch high when '
              'it is done the gains are kept, with it low they are put back.',
         links=[('VTOL Quicktune', f'{QUADPLANE}quicktune.html')]),
    vtol('vtol_throttle', 'VTOL throttle controller',
         'The height a QuadPlane holds while hovering depends on its throttle controller, scaled by the throttle it hovers at.',
         'After a hover has learned Q_M_THST_HOVER, and the attitude is tuned.', rule='quadThrottle',
         changes=[('Q_A_THR_MIX_MAN', 0.5, 'Prioritise the attitude over the throttle in the manual VTOL modes'),
                  ('Q_P_D_ACC_P', None, 'A tenth of Q_M_THST_HOVER'), ('Q_P_D_ACC_I', None, 'A fifth of Q_M_THST_HOVER'),
                  ('Q_P_ACCZ_P', None, 'Q_M_THST_HOVER (before ArduPlane 4.7)'),
                  ('Q_P_ACCZ_I', None, 'Twice Q_M_THST_HOVER (before ArduPlane 4.7)')],
         params=['Q_M_THST_HOVER'],
         links=[('QuadPlane tuning', f'{QUADPLANE}quadplane-vtol-tuning.html')]),
]

PLANE_STEPS = [
    ('Basic configuration', False, [
        *VTOL_FRAME,
        step('servo_functions', 'Servo outputs',
             'The flight controller has to know which output moves which control surface, and which way.',
             'Everything that follows, from the radio\'s trims to the first flight, acts through these outputs.',
             params=['SERVO1_FUNCTION', 'SERVO2_FUNCTION', 'SERVO3_FUNCTION', 'SERVO4_FUNCTION', 'SERVO1_REVERSED',
                     'SERVO2_REVERSED', 'SERVO4_REVERSED'],
             pages=['setup.servo-output'], assistant='planeServos',
             note='Choose what each output drives below. A new surface starts with the safe travel, 1400 to 1600: widen it once '
                  'it moves the right way. Check that every surface moves the right way, with the radio and in FBWA mode.',
             links=[('Choosing servo output functions', f'{PLANE}servo-functions.html'),
                    ('RC input throw and trim', f'{PLANE}rc-throw-trim.html')]),
        *VTOL_SETUP,
        *common(PLANE),
        battery(PLANE),
        step('flight_modes', 'Flight modes',
             'The modes on the transmitter\'s switch are those the pilot can choose in flight.',
             'The first flights need FBWA, a mode to recover in (Manual, if you can fly it) and RTL; tuning needs AUTOTUNE on the '
             'mode switch or on a switch of its own (RCx_OPTION 107).',
             params=['FLTMODE_CH', 'FLTMODE1', 'FLTMODE2', 'FLTMODE3', 'FLTMODE4', 'FLTMODE5', 'FLTMODE6'],
             pages=['setup.flight-modes'], links=[('Flight modes', f'{PLANE}flight-modes.html'), (
                 'Transmitter flight mode setup', f'{PLANE}common-rc-transmitter-flight-mode-configuration.html')]),
        step('esc', 'ESC calibration',
             'The ESC has to know the throttle\'s range, so that the throttle the flight controller asks for is what the motor gives.',
             'The motor is tested before the first flight. Take the propeller off.',
             need=80, params=['THR_MIN', 'THR_MAX'], links=[('ESC calibration', f'{PLANE}common-esc-calibration.html')]),
        step('airspeed_sensor', 'Airspeed sensor',
             'With an airspeed sensor the plane knows how fast it flies through the air, which keeps it from stalling.',
             'It is set before the airspeeds, and calibrated on the ground before every flight.',
             need=60, params=['ARSPD_TYPE', 'ARSPD_USE', 'ARSPD_RATIO', 'ARSPD_OFFSET', 'ARSPD_SKIP_CAL'], pages=['setup.airspeed'],
             note='Without an airspeed sensor, set ARSPD_TYPE to 0: it is an MS4525 sensor otherwise.\n'
                  'Cover the pitot tube while the plane starts. Blowing into it should show 6 m/s or more.',
             links=[('Calibrating an airspeed sensor', f'{PLANE}calibrating-an-airspeed-sensor.html')]),
        step('airspeeds', 'Airspeeds',
             'The plane\'s speeds keep it from stalling, and scale its control gains with speed.',
             'Autotune does nothing below the minimum airspeed, and SCALING_SPEED must not change after tuning.',
             rule='planeSpeeds', pages=['config.basic-tuning-plane'],
             changes=[('AIRSPEED_MIN', None, 'At least 25% above the stall speed'),
                      ('AIRSPEED_CRUISE', None, 'The cruise speed'),
                      ('AIRSPEED_MAX', None, 'About twice the cruise speed, and at least 50% above the minimum'),
                      ('SCALING_SPEED', None, 'Close to the cruise speed. It scales the gains: do not change it after tuning')],
             note='The maximum should be a little below what the plane reaches in level flight at full throttle (THR_MAX).',
             links=[('Airspeed parameters setup', f'{PLANE}airspeed-parameters-setup.html')]),
        step('failsafe', 'Failsafes',
             'The failsafes say what the plane does when the radio, the ground station or the battery fails.',
             'They have to work before the first flight. Test them on the ground, propeller off, by switching the transmitter off.',
             params=['THR_FAILSAFE', 'THR_FS_VALUE', 'FS_SHORT_ACTN', 'FS_LONG_ACTN', 'FS_LONG_TIMEOUT', 'FS_GCS_ENABL',
                     'BATT_FS_LOW_ACT', 'BATT_FS_CRT_ACT'], pages=['setup.failsafe'],
             links=[('Failsafe function', f'{PLANE}apms-failsafe-function.html'),
                    ('EKF failsafe', f'{PLANE}common-ekf-inav-failsafe.html')]),
        step('auto_trim', 'Servo trim', 'The surfaces\' middle positions decide what the plane does with the sticks centred.',
             'Before the first flight, so that it flies level with the sticks let go.', need=70,
             params=['SERVO_AUTO_TRIM', 'SERVO1_TRIM', 'SERVO2_TRIM', 'SERVO4_TRIM'],
             links=[('Automatic trim', f'{PLANE}auto-trim.html')]),
    ]),
    ('First flights', False, [
        step('preflight', 'Before the first flight',
             'Most crashes of a first flight come from a surface that moves the wrong way.',
             'Before every flight, and the first most of all.',
             note='Keep the plane still for 30 seconds after power-up while the gyroscopes calibrate. Cover the pitot tube.\n'
                  'Wait for a GNSS fix. Hold the plane in FBWA and tilt it: the surfaces must move to bring it back to level.\n'
                  'The centre of gravity is where the plans say: a little nose-heavy is safer than tail-heavy.\n'
                  'RTL_ALTITUDE is the height it comes back at: above every tree and building around.',
             params=['PTCH_LIM_MAX_DEG', 'PTCH_LIM_MIN_DEG', 'ROLL_LIMIT_DEG', 'STAB_PITCH_DOWN', 'RTL_ALTITUDE'],
             links=[('Starting up and calibrating', f'{PLANE}starting-up-and-calibrating-arduplane.html')]),
        *VTOL_FLIGHTS,
        step('first_flight', 'First flight and level',
             'The first flight shows whether the plane is controlled, and where it flies level.',
             'Before tuning: tuning needs a plane that flies in FBWA.',
             params=['PTCH_TRIM_DEG'],
             note='Fly in Manual or FBWA. With the sticks centred in FBWA the plane should fly level: if it climbs or sinks at '
                  'cruise, change PTCH_TRIM_DEG. On the next flight switch to RTL to check that it comes back.',
             links=[('Starting up and calibrating', f'{PLANE}starting-up-and-calibrating-arduplane.html')]),
    ]),
    ('Tuning', False, [
        *VTOL_TUNING,
        step('autotune_setup', 'Autotune setup', 'Autotune finds the gains of roll and pitch (and yaw) while the plane flies.',
             'Roll and pitch are tuned first: the speed, height and navigation controllers rely on them.',
             changes=[('AUTOTUNE_LEVEL', 6, 'A medium tune. 7 is sharper; gliders use 2 or 3'),
                      ('AUTOTUNE_AXES', 7, 'Roll, pitch and yaw')],
             params=['RLL_RATE_SMAX', 'PTCH_RATE_SMAX', 'FLTMODE1'], pages=['setup.flight-modes'],
             note='Put AUTOTUNE on the mode switch, or on a switch of its own (RCx_OPTION 107). Check that every surface moves the right way, and that AIRSPEED_MIN is right: '
                  'autotune does nothing below it. RLL_RATE_SMAX and PTCH_RATE_SMAX limit how fast the servos are asked to move.',
             links=[('Automatic tuning with AUTOTUNE', f'{PLANE}automatic-tuning-with-autotune.html'),
                    ('Tuning quick start', f'{PLANE}tuning-quickstart.html')]),
        step('autotune', 'Autotune flight', 'The gains are learned from sharp movements of the sticks.',
             'After the setup, on a calm day.',
             params=['RLL_RATE_FF', 'RLL_RATE_P', 'RLL_RATE_I', 'RLL_RATE_D', 'PTCH_RATE_FF', 'PTCH_RATE_P', 'PTCH_RATE_I',
                     'PTCH_RATE_D', 'YAW_RATE_ENABLE'],
             note='Fly in AUTOTUNE above the minimum airspeed and make at least 20 sharp movements on each axis. The gains are '
                  'saved as you go. You may take off in AUTOTUNE, or switch to it at a safe height in steady flight. If pitch '
                  'oscillates slowly (1 or 2 times a second) afterwards, halve PTCH_RATE_I. Then look at the log for '
                  'oscillation, busy surfaces and vibration.',
             links=[('Automatic tuning with AUTOTUNE', f'{PLANE}automatic-tuning-with-autotune.html'),
                    ('Roll and pitch by hand', f'{PLANE}new-roll-and-pitch-tuning.html')]),
        step('turns', 'Turns: pitch and rudder', 'In a turn the plane needs more elevator, and some rudder, to keep its height and '
             'not slip.', 'After roll and pitch are tuned.', need=60, rule='planeTurns',
             changes=[('PTCH2SRV_RMAX_UP', None, '560 divided by the cruise speed: about 1 g'),
                      ('PTCH2SRV_RMAX_DN', None, '560 divided by the cruise speed: about 1 g')],
             params=['PTCH2SRV_RLL', 'KFF_RDDRMIX', 'YAW2SRV_DAMP', 'YAW2SRV_RLL', 'YAW2SRV_INT', 'YAW2SRV_SLIP'],
             note='PTCH2SRV_RLL (0.7 to 1.4) keeps the height in turns. KFF_RDDRMIX (no more than 1) mixes rudder into turns.',
             links=[('Roll and pitch by hand', f'{PLANE}new-roll-and-pitch-tuning.html')]),
        step('airspeed_calibration', 'Airspeed calibration in flight', 'The airspeed sensor\'s ratio is learned in flight.',
             'Before tuning speed and height, which go by the airspeed.', need=50,
             changes=[('ARSPD_AUTOCAL', 1, 'Learns the ratio. Fly about 5 minutes, then go to the next step')],
             params=['ARSPD_RATIO'], note='Only with an airspeed sensor. Fly circuits, not long straight stretches.',
             links=[('Calibrating an airspeed sensor', f'{PLANE}calibrating-an-airspeed-sensor.html')]),
        step('airspeed_calibration_finish', 'Airspeed calibration done', 'The ratio has been learned.',
             'It is not to be learned again on long level flights.', need=50,
             changes=[('ARSPD_AUTOCAL', 0, 'The ratio is learned')], params=['ARSPD_RATIO'],
             links=[('Calibrating an airspeed sensor', f'{PLANE}calibrating-an-airspeed-sensor.html')]),
        step('tecs', 'Speed and height (TECS): limits', 'The speed and height controller has to know what the plane can do: its '
             'climb, its sink and the throttle it cruises at.', 'After the pitch is tuned, and the airspeed calibrated.',
             params=['TRIM_THROTTLE', 'THR_MAX', 'TECS_CLMB_MAX', 'TECS_SINK_MIN', 'TECS_SINK_MAX', 'TECS_PITCH_MAX',
                     'PTCH_LIM_MAX_DEG', 'PTCH_LIM_MIN_DEG'], pages=['config.basic-tuning-plane'],
             note='Measure them in FBWA: TRIM_THROTTLE is the throttle that holds the cruise speed level; TECS_CLMB_MAX about 80% of '
                  'the climb at full throttle; TECS_SINK_MIN the sink with the throttle closed at cruise speed. An electric '
                  'plane has only about 80% of its power at the end of a flight.',
             links=[('TECS tuning guide', f'{PLANE}tecs-total-energy-control-system-for-speed-height-tuning-guide.html')]),
        step('tecs_tune', 'Speed and height (TECS): tuning', 'The plane should hold its height within 10 metres, and its speed.',
             'After the limits.', need=70,
             params=['TECS_TIME_CONST', 'TECS_PTCH_DAMP', 'TECS_SPDWEIGHT', 'TECS_PTCH_FF_K', 'TECS_RLL2THR', 'THR_SLEWRATE'],
             note='Loiter and watch the height. TECS_TIME_CONST goes up in steps of 1 (to no more than 10), TECS_PTCH_DAMP in '
                  'steps of 0.1 (to no more than 0.5). Gliders use TECS_SPDWEIGHT 2.',
             links=[('TECS tuning guide', f'{PLANE}tecs-total-energy-control-system-for-speed-height-tuning-guide.html')]),
        step('navigation', 'Navigation', 'The navigation controller decides how sharply the plane turns towards its path.',
             'Last: it relies on every controller before it.',
             params=['NAVL1_PERIOD', 'NAVL1_DAMPING', 'WP_RADIUS', 'WP_LOITER_RAD', 'ROLL_LIMIT_DEG'],
             note='Fly a rectangle in AUTO. If the turns are slow, take 5 off NAVL1_PERIOD; if it weaves, add 1 or 2. '
                  'WP_RADIUS about the turn\'s radius.', links=[('Navigation tuning', f'{PLANE}navigation-tuning.html')]),
        rangefinder(PLANE, ['RNGFND_LANDING'], 'Only with a rangefinder. RNGFND_LANDING 1 uses it for the landing\'s flare. '
                    'Its type is read only as the vehicle starts: reboot after changing it.'),
    ]),
]

ROVER_STEPS = [
    ('Basic configuration', False, [
        step('frame', 'Frame', 'A boat behaves unlike a car: it holds its position after a mission, and filters its height.',
             'The outputs and the tuning depend on it.', rule='roverFrame', pages=['setup.frame-type'],
             changes=[('FRAME_CLASS', None, 'A rover or a boat')], params=['FRAME_TYPE'],
             links=[('Boat configuration', f'{ROVER}boat-configuration.html')]),
        *common(ROVER),
        battery(ROVER, [('BATT_LOW_MAH', None, '20% of the capacity')]),
        step('outputs', 'Motor and steering outputs', 'The flight controller has to know which output steers and which drives.',
             'Before the motors are tested.', rule='roverOutputs', pages=['setup.servo-output'],
             changes=[('SERVO1_FUNCTION', None, 'Ground steering, or the left motor of a skid-steering vehicle'),
                      ('SERVO3_FUNCTION', None, 'Throttle, or the right motor of a skid-steering vehicle')],
             params=['MOT_PWM_TYPE', 'MOT_PWM_FREQ', 'MOT_REV_DELAY'],
             note='Set the ESC to drive forward and reverse.',
             links=[('Motor and servo connections', f'{ROVER}rover-motor-and-servo-connections.html'),
                    ('Motor and servo configuration', f'{ROVER}rover-motor-and-servo-configuration.html')]),
        step('motor_test', 'Motor test and minimum throttle', 'Each motor has to turn the right way, from the least throttle that '
             'moves it.', 'Before the first drive. Lift the wheels off the ground; mind a boat\'s propellers.',
             pages=['setup.motor-test'], params=['MOT_THR_MIN', 'SERVO1_REVERSED', 'SERVO3_REVERSED'],
             note='Test at 20% throttle. Reverse an output that turns the wrong way. Raise the throttle until the motor just '
                  'turns, and set MOT_THR_MIN to it.',
             links=[('Motor and servo configuration', f'{ROVER}rover-motor-and-servo-configuration.html')]),
        step('esc', 'ESC calibration', 'The ESC has to know the throttle\'s range.', 'Before the first drive.', need=80,
             links=[('ESC calibration', f'{ROVER}common-esc-calibration.html')]),
        step('modes', 'Modes and switches', 'The modes on the transmitter\'s switch are those the driver can choose.',
             'The first drive needs Manual, tuning needs Acro, and a switch to learn the cruise speed (LearnCruise Speed, 50).',
             params=['MODE_CH', 'MODE1', 'MODE2', 'MODE3', 'MODE4', 'MODE5', 'MODE6', 'RC7_OPTION', 'RC8_OPTION'],
             pages=['setup.flight-modes', 'setup.channel-actions'],
             links=[('Control modes', f'{ROVER}rover-control-modes.html')]),
        step('failsafe', 'Failsafes', 'The failsafes say what the vehicle does when the radio, the ground station or the battery '
             'fails, or it crashes.', 'They have to work before the first drive.',
             params=['FS_ACTION', 'FS_TIMEOUT', 'FS_THR_ENABLE', 'FS_THR_VALUE', 'FS_GCS_ENABLE', 'FS_EKF_ACTION',
                     'FS_CRASH_CHECK', 'FS_OPTIONS', 'BATT_FS_LOW_ACT', 'BATT_FS_CRT_ACT'], pages=['setup.failsafe'],
             links=[('Failsafes', f'{ROVER}rover-failsafes.html')]),
    ]),
    ('First drive', False, [
        step('first_drive', 'First drive', 'The first drive shows that the vehicle is controlled.', 'Before tuning.',
             note='Arm and drive in Manual. If it pulls to one side with the steering centred, save the steering trim.',
             params=['SERVO1_TRIM'],
             links=[('Arming', f'{ROVER}arming-your-rover.html'), ('Steering trim', f'{ROVER}savetrim.html'),
                    ('Pre-arm checks', f'{ROVER}common-prearm-safety-checks.html')]),
    ]),
    ('Tuning', False, [
        step('cruise', 'Cruise speed and throttle', 'The cruise throttle and speed are the controllers\' starting point.',
             'First: speed and steering are tuned from them.', params=['CRUISE_SPEED', 'CRUISE_THROTTLE'],
             note='Drive in Manual at 50 to 80% throttle. Move the LearnCruise switch high for a few seconds and back: the '
                  'message "Cruise Learned" says the values are set.',
             links=[('Speed and throttle tuning', f'{ROVER}rover-tuning-throttle-and-speed.html')]),
        step('speed', 'Speed controller', 'The speed controller holds the speed asked for.',
             'After the cruise values.', changes=[('GCS_PID_MASK', 2, 'Shows the throttle controller\'s values to tune with')],
             params=['ATC_SPEED_P', 'ATC_SPEED_I', 'ATC_SPEED_D', 'ATC_ACCEL_MAX', 'ATC_DECEL_MAX', 'MOT_SLEWRATE'],
             pages=['config.basic-tuning-rover'],
             note='Drive in Acro and compare the speed asked for with the speed reached. Tune ATC_SPEED_P, then ATC_SPEED_I (lower '
                  'than P). ATC_ACCEL_MAX and ATC_DECEL_MAX are what the vehicle can do.',
             links=[('Speed and throttle tuning', f'{ROVER}rover-tuning-throttle-and-speed.html')]),
        step('turn_rate', 'Turn rate: feed-forward', 'The turn rate controller turns as fast as asked.',
             'After the speed.', changes=[('GCS_PID_MASK', 1, 'Shows the steering controller\'s values to tune with')],
             params=['ACRO_TURN_RATE', 'ATC_STR_RAT_FF'], pages=['config.basic-tuning-rover'],
             note='Set ACRO_TURN_RATE to the fastest turn the vehicle makes (deg/s). Drive in Acro at a medium speed and tune '
                  'ATC_STR_RAT_FF: more if it turns too slowly, less if it overshoots.',
             links=[('Turn rate tuning', f'{ROVER}rover-tuning-steering-rate.html')]),
        step('turn_rate_pid', 'Turn rate: P, I and limit', 'The rest of the turn rate controller follows from its feed-forward.',
             'After the feed-forward.', rule='roverSteering',
             changes=[('ATC_STR_RAT_P', None, '20% of the feed-forward'), ('ATC_STR_RAT_I', None, 'The same as P'),
                      ('ATC_STR_RAT_D', 0, 'Normally none'), ('ATC_STR_RAT_MAX', None, 'The same as ACRO_TURN_RATE'),
                      ('GCS_PID_MASK', 0, 'Tuning is done')],
             links=[('Turn rate tuning', f'{ROVER}rover-tuning-steering-rate.html'),
                    ('QuickTune', f'{ROVER}quiktune.html')]),
        step('pivot', 'Pivot turns', 'A skid-steering vehicle can turn on the spot at a sharp corner.',
             'Only for skid steering, after the turn rate.', need=30,
             params=['WP_PIVOT_ANGLE', 'WP_PIVOT_RATE', 'ATC_STR_ANG_P', 'ATC_STR_ACC_MAX', 'ATC_STR_DEC_MAX'],
             note='WP_PIVOT_ANGLE 0 turns pivoting off; otherwise not below 30 (60 for example).',
             links=[('Pivot turns', f'{ROVER}rover-tuning-pivot-turns.html')]),
        step('navigation', 'Navigation', 'The position controller keeps the vehicle on its path.', 'Last.',
             changes=[('PSC_VEL_I', 0, 'Off while P is tuned'), ('PSC_VEL_D', 0, 'Off while P is tuned')],
             params=['PSC_VEL_P', 'PSC_POS_P', 'WP_SPEED', 'WP_RADIUS', 'TURN_RADIUS', 'ATC_TURN_MAX_G'],
             note='Drive a rectangle in Auto. Raise PSC_VEL_P until the corners are followed well without weaving on the straights.',
             links=[('Navigation tuning', f'{ROVER}rover-tuning-navigation.html')]),
        step('navigation_finish', 'Navigation: I and D', 'The rest of the position controller follows from its P.',
             'After PSC_VEL_P.', rule='roverNavigation', need=70,
             changes=[('PSC_VEL_I', None, '20% of PSC_VEL_P')], params=['PSC_VEL_D'],
             note='PSC_VEL_D, if any, no more than 10% of PSC_VEL_P.',
             links=[('Navigation tuning', f'{ROVER}rover-tuning-navigation.html')]),
        rangefinder(ROVER),
    ]),
]

AXES = {1: 'Roll', 2: 'Pitch', 3: 'Roll and pitch', 4: 'Yaw'}
SEQ = {1: 'The feed-forward', 2: 'The rate P and D', 4: 'The angle P'}

HELI_PAGES_NOTE = ('Use the Heli Setup page or the Full Parameter List: Basic and Extended Tuning make changes that do not suit '
                   'a helicopter.')

HELI_STEPS = [
    ('Basic configuration', False, [
        step('frame', 'Frame', 'The firmware has to know the kind of helicopter: single or dual rotor, flybar or flybarless.',
             'Everything else depends on it.', params=['FRAME_CLASS', 'H_FLYBAR_MODE', 'H_OPTIONS'], pages=['setup.frame-type'],
             links=[('Hardware configuration', f'{COPTER}traditional-helicopter-configuring-hardware.html')]),
        *common(COPTER),
        battery(COPTER),
        step('outputs', 'Servo outputs', 'The flight controller has to know which output drives which servo, the tail and the '
             'motor.', 'Before the swashplate is set up.', pages=['setup.servo-output'],
             params=['SERVO1_FUNCTION', 'SERVO2_FUNCTION', 'SERVO3_FUNCTION', 'SERVO4_FUNCTION', 'SERVO8_FUNCTION'],
             links=[('Connecting the flight controller', f'{COPTER}traditional-helicopter-connecting-apm.html')]),
        step('swashplate', 'Swashplate', 'The swashplate\'s kind and its servos\' directions make the blades go where the sticks '
             'say.', 'Before its limits are set.', pages=['setup.heli-setup'],
             params=['H_SW_TYPE', 'H_SW_COL_DIR', 'H_SW_LIN_SVO', 'H_SV_MAN', 'SERVO1_REVERSED', 'SERVO2_REVERSED',
                     'SERVO3_REVERSED', 'SERVO1_TRIM', 'SERVO2_TRIM', 'SERVO3_TRIM'],
             note=f'Level the swashplate with the servos as close to 1500 as you can. {HELI_PAGES_NOTE}',
             links=[('Swashplate setup', f'{COPTER}traditional-helicopter-swashplate-setup.html')]),
        step('collective', 'Collective and cyclic', 'The blades\' pitch limits decide the helicopter\'s thrust, and its control.',
             'After the swashplate.', rule='heliCollective', pages=['setup.heli-setup'],
             changes=[('H_COL_LAND_MIN', None, '2 degrees below the pitch of no thrust')],
             params=['H_COL_MIN', 'H_COL_MAX', 'H_COL_ZERO_THRST', 'H_COL_ANG_MIN', 'H_COL_ANG_MAX', 'H_CYC_MAX', 'IM_STB_COL_1',
                     'IM_STB_COL_2', 'IM_STB_COL_3', 'IM_STB_COL_4'],
             note='Measure the blades\' pitch at H_COL_MIN and H_COL_MAX and enter it as H_COL_ANG_MIN and H_COL_ANG_MAX: -2 to '
                  '+12 degrees for the first flights. H_COL_ZERO_THRST is 0 for symmetric blades.',
             links=[('Swashplate setup', f'{COPTER}traditional-helicopter-swashplate-setup.html')]),
        step('tail', 'Tail rotor', 'The tail holds the heading against the main rotor\'s torque.', 'After the collective.',
             rule='heliTail', pages=['setup.heli-setup'],
             changes=[('H_COL2YAW', 0.5, 'A start: raise it until changes of collective no longer turn the helicopter'),
                      ('H_DDFP_BAT_V_MAX', None, 'For a tail motor: 4.2 volts a cell'),
                      ('H_DDFP_BAT_V_MIN', None, 'For a tail motor: 3.3 volts a cell')],
             params=['H_TAIL_TYPE', 'H_GYR_GAIN', 'H_TAIL_SPEED', 'H_DDFP_THST_EXPO', 'H_YAW_TRIM'],
             links=[('Tail rotor setup', f'{COPTER}traditional-helicopter-tailrotor-setup.html')]),
        step('rsc', 'Rotor speed', 'The rotor speed controller spins the rotor up and holds its speed.', 'Before the ESC '
             'calibration and the first flight.', rule='heliRsc', pages=['setup.heli-setup'],
             changes=[('H_RSC_CRITICAL', None, 'Reached about 3 seconds before the end of the run-up')],
             params=['H_RSC_MODE', 'H_RSC_SETPOINT', 'H_RSC_IDLE', 'H_RSC_RAMP_TIME', 'H_RSC_RUNUP_TIME', 'H_RSC_THRCRV_0',
                     'H_RSC_THRCRV_25', 'H_RSC_THRCRV_50', 'H_RSC_THRCRV_75', 'H_RSC_THRCRV_100'],
             note='H_RSC_RUNUP_TIME must be at least H_RSC_RAMP_TIME. Mode 1 (passthrough) is not recommended.',
             links=[('Rotor speed control', f'{COPTER}traditional-helicopter-rsc-setup.html'),
                    ('Internal governor', f'{COPTER}traditional-helicopter-internal-rsc-governor.html')]),
        step('esc', 'ESC calibration', 'The ESC has to know the throttle\'s range.', 'Before the first flight. Take the blades '
             'off.', need=80, links=[('ESC calibration', f'{COPTER}traditional-helicopter-esc-calibration.html')]),
        step('flight_modes', 'Flight modes', 'The modes on the transmitter\'s switch are those the pilot can choose.',
             'The first flight needs Stabilize; tuning AltHold and AutoTune.',
             params=['FLTMODE_CH', 'FLTMODE1', 'FLTMODE2', 'FLTMODE3', 'FLTMODE4', 'FLTMODE5', 'FLTMODE6'],
             pages=['setup.flight-modes'], links=[('Flight modes', f'{COPTER}flight-modes.html')]),
        step('failsafe', 'Failsafes', 'The failsafes say what the helicopter does when the radio, the ground station or the '
             'battery fails.', 'They have to work before the first flight.', pages=['setup.failsafe'],
             params=['FS_THR_ENABLE', 'FS_THR_VALUE', 'FS_GCS_ENABLE', 'BATT_FS_LOW_ACT', 'BATT_FS_CRT_ACT'],
             links=[('Failsafes', f'{COPTER}failsafe-landing-page.html')]),
        step('initial_atc', 'First values of the attitude control', 'These are the starting values the tuning guide gives.',
             'Before the first hover.',
             changes=[('ATC_ACC_P_MAX', 1100, ''), ('ATC_ACC_R_MAX', 1100, ''), ('ATC_ACCEL_P_MAX', 110000, ''),
                      ('ATC_ACCEL_R_MAX', 110000, ''), ('ATC_ANG_PIT_P', 4.5, ''), ('ATC_ANG_RLL_P', 4.5, ''),
                      ('ATC_ANG_YAW_P', 4.5, ''),
                      *[(f'ATC_RAT_{axis}_{name}', value, '') for axis in ('PIT', 'RLL') for name, value in (
                          ('FF', 0.15), ('P', 0), ('I', 0.1), ('D', 0), ('ILMI', 0.05), ('IMAX', 0.4), ('FLTD', 0),
                          ('FLTE', 20), ('FLTT', 20))],
                      *[(f'ATC_RAT_YAW_{name}', value, '') for name, value in (
                          ('FF', 0), ('P', 0.18), ('I', 0.12), ('D', 0.003), ('ILMI', 0), ('IMAX', 0.33), ('FLTD', 0),
                          ('FLTE', 20), ('FLTT', 20))],
                      ('ATC_INPUT_TC', 0.15, '')],
             note='A helicopter with a slow rotor (like many UAVs) starts with ATC_RAT_YAW_FF 0.05.',
             links=[('Preparing for tuning', f'{COPTER}traditional-helicopter-tuning-preparing.html')]),
    ]),
    ('First flights', False, [
        step('preflight', 'Pre-flight tests', 'Each control has to move the right way before the helicopter flies.',
             'Before the first flight.',
             note='In Stabilize, tilt the helicopter by hand: the swashplate tilts against it. Turn it quickly: the tail fights '
                  'the turn. Then check the transmitter\'s sticks.',
             links=[('Pre-flight testing', f'{COPTER}trad-heli-preflight-testing.html')]),
        step('first_hover', 'First hover', 'The first hover shows that the helicopter is controlled, and how it hangs.',
             'Before trimming and tuning.', changes=[('ATC_HOVR_ROL_TRM', 0, 'Measured on this flight')],
             note='The centre of gravity is on the main shaft. Spin up and check that the blades track. Hover in Stabilize with '
                  'small corrections.', links=[('First flight tests', f'{COPTER}traditional-helicopter-first-flight-tests.html')]),
        step('hover_trim', 'Hover trim', 'A helicopter hovers leaning a little to one side; the flight controller has to know '
             'by how much.', 'After the first hover.', params=['ATC_HOVR_ROL_TRM', 'AHRS_TRIM_Y'],
             note='Enter the roll angle of the hover in centidegrees (3.5 degrees is 350; negative for a rotor that turns '
                  'anticlockwise), and the pitch in AHRS_TRIM_Y (radians). Do not trim with the transmitter.',
             links=[('First flight tests', f'{COPTER}traditional-helicopter-first-flight-tests.html')]),
        step('notch', 'Notch filter', 'The rotor shakes the gyroscopes; a notch filter takes that out.',
             'Before tuning: gains can only be high on a quiet signal.', need=80,
             params=['INS_HNTCH_ENABLE', 'INS_HNTCH_MODE', 'INS_HNTCH_FREQ', 'INS_HNTCH_REF', 'LOG_BITMASK'],
             links=[('Notch filter for helicopters', f'{COPTER}common-imu-notch-filtering-helicopter-setup.html'),
                    ('Preparing for tuning', f'{COPTER}traditional-helicopter-tuning-preparing.html')]),
    ]),
    ('Tuning', False, [
        *[step(key, title, why, 'After a hover that hardly drifts, on a calm day.', rule=rule,
               changes=[('AUTOTUNE_AXES', axes, AXES[axes]), ('AUTOTUNE_SEQ', seq, SEQ[seq]),
                        *([('AUTOTUNE_GN_MAX', gain, 'The guide\'s value for this axis')] if gain else []),
                        *([('AUTOTUNE_FRQ_MAX', None, 'A rotor smaller than 1.2 m')] if rule else [])],
               params=['AUTOTUNE_VELXY_P', 'AUTOTUNE_FRQ_MIN'],
               note='In AltHold, spin up and climb to 3 to 5 metres over a 50 by 50 metre area, then switch to AutoTune with the '
                    'sticks centred. It takes up to 15 minutes. Land and disarm in AutoTune to keep the gains.',
               links=[('Autotune', f'{COPTER}traditional-helicopter-autotune.html'),
                      ('Tuning by hand', f'{COPTER}traditional-helicopter-manual-tuning.html')])
          for key, title, why, axes, seq, gain, rule in [
              ('autotune_ff', 'Autotune: roll and pitch feed-forward', 'The feed-forward makes the rates follow the sticks.',
               3, 1, None, 'heliAutotune'),
              ('autotune_pitch', 'Autotune: pitch rate', 'The rate gains hold pitch against disturbance.', 2, 2, 1.8, ''),
              ('autotune_roll', 'Autotune: roll rate', 'The rate gains hold roll against disturbance.', 1, 2, 1.8, ''),
              ('autotune_angle', 'Autotune: roll and pitch angle', 'The angle gains hold the attitude.', 3, 4, 1.8, ''),
              ('autotune_yaw', 'Autotune: yaw rate', 'The rate gains hold the heading against disturbance.', 4, 2, 1.0, ''),
              ('autotune_yaw_angle', 'Autotune: yaw angle', 'The angle gain holds the heading.', 4, 4, 1.8, ''),
          ]],
    ]),
]

VEHICLES = {
    'plane': (PLANE_STEPS, 'ArduPlane'), 'rover': (ROVER_STEPS, 'Rover'), 'heli': (HELI_STEPS, 'ArduCopter'),
}


def build(kind, phases):
    number = vtol = 0
    out = []
    for name, optional, steps in phases:
        listed = []
        for one in steps:
            key = one.pop('key')
            if one['when']:
                vtol += 1
                listed.append({'id': f'{kind}_{number:02}q{vtol}_{key}', **one, 'title': f'Q{vtol}. {one["title"]}', 'scripts': []})
                continue
            number += 1
            listed.append({'id': f'{kind}_{number:02}_{key}', **one, 'title': f'{number}. {one["title"]}', 'scripts': []})
        out.append({'name': name, 'optional': optional, 'steps': listed})
    return out


def check(kind, phases, definitions):
    known = set(re.findall(r'<param humanName="[^"]*" name="(?:[A-Za-z0-9]+:)?([A-Z0-9_]+)"', definitions.read_text()))
    # Named only for the older firmware (a helicopter's flybar and external gyro went in 4.7: ArduPilot e891620ec1).
    older = {'ATC_ACCEL_P_MAX', 'ATC_ACCEL_R_MAX', 'H_FLYBAR_MODE', 'H_GYR_GAIN', 'Q_P_ACCZ_P', 'Q_P_ACCZ_I'}
    unknown = sorted({name for phase in phases for one in phase['steps'] for name in one['params']} - known - older)
    if unknown:
        sys.exit(f'{kind}: not parameters of ArduPilot: {", ".join(unknown)}')


def main():
    for kind, (phases, firmware) in VEHICLES.items():
        built = build(kind, phases)
        if len(sys.argv) > 1:
            check(kind, built, pathlib.Path(sys.argv[1]) / f'{firmware}.xml')
        out = {'source': 'https://ardupilot.org', 'phases': built}
        (ROOT / f'apps/ui/src/wizard/{kind}.json').write_text(json.dumps(out, indent=1, ensure_ascii=False) + '\n')


main()
