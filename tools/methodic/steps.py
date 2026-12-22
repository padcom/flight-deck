#!/usr/bin/env python3
"""Writes the wizard's steps for multicopters (apps/ui/src/wizard/copter.json) from a checkout of ArduPilot's Methodic Configurator.

  python3 tools/methodic/steps.py <checkout>

Only the multicopter's: those of the other vehicles are still mostly copies of them (vehicles.py writes theirs). A value that
has to be worked out is null: apps/ui/src/wizard/values.ts does that, by the step's rule.
"""
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).parents[2]
CHECKOUT = pathlib.Path(sys.argv[1])
SOURCE = CHECKOUT / 'ardupilot_methodic_configurator'
TEMPLATES = ('empty_4.6.x', 'empty_4.7.x')
NAMES = {
    'imu': 'IMU', 'esc': 'ESC', 'gnss': 'GNSS', 'osd': 'OSD', 'id': 'ID', 'atc': 'attitude control', 'pid': 'PID', 'ekf': 'EKF',
    'ff': 'feed-forward', 'yawd': 'yaw D',
}

TITLES = {
    '05_remote_controller_receiver': 'Radio receiver', '06_remote_controller_controller': 'Radio transmitter',
    '13_initial_atc': 'First values of the attitude control', '30_ekf_config': 'EKF configuration',
    '37_evaluate_the_aircraft_tune_ff_disable': 'Evaluate the tune without feed-forward',
    '38_evaluate_the_aircraft_tune_ff_enable': 'Evaluate the tune with feed-forward', '50_pid_d_ff': 'PID D feed-forward',
    '66_precision_land': 'Precision landing',
}

# The pages of Flight Deck's Setup and Config where a step is done, by the step's number.
PAGES = {
    '05': ['setup.serial-ports'], '06': ['setup.radio-calibration', 'setup.channel-actions'], '07': ['setup.serial-ports'],
    '08': ['setup.serial-ports'], '09': ['setup.battery-monitor'], '10': ['setup.battery-monitor'],
    '11': ['setup.frame-type', 'setup.servo-output'], '14': ['setup.motor-test'], '16': ['setup.accel-calibration'],
    '17': ['setup.accel-calibration'], '19': ['setup.compass'], '21': ['config.onboard-osd'], '22': ['setup.flight-modes'],
    '24': ['setup.failsafe', 'config.geofence'], '27': ['config.extended-tuning'], '33': ['config.mavftp'],
    '35': ['config.mavftp'], '62': ['setup.range-finder'], '67': ['setup.optical-flow'],
}
# How values.ts works out a step's values.
RULES = {
    '10_battery': 'battery', '12_motor': 'motors', '13_initial_atc': 'attitude', '14_esc': 'escs',
    '25_motor_notch_filter_setup': 'notch', '26_motor_notch_logging': 'logging', '28_throttle_controller': 'throttle',
    '31_pid_notch_filter_logging': 'imuLogging', '43_autotune_yaw_setup': 'yawFilter',
}
# What is said of Methodic Configurator's own windows, as it is here.
WORDS = {
    'Derived from vehicle component editor propeller size': "Worked out from the propellers' size",
    "depends on the vehicle's propeller size defined in the component editor window": "depends on the propellers' size",
    'specified in the component editor': "given in 'Your vehicle'",
    'Specified in component editor window': "Given in 'Your vehicle'",
    'Done before sensor calibration in Mission Planner to minimize the changes the user has to do in mission planner':
        'Done before the sensors are calibrated, to have fewer changes to make there',
    'on 28_throttle_controller.param file': 'in step 28',
    'change the values here and upload to the FC': 'change the values here and write them',
    '. Plugin changes are staged; press parameter upload to write them to the flight controller': '',
    'MAGFit Webtool and YOU manually uploaded the result to the FC already': 'Write the result of the MAGFit web tool to the vehicle',
}
# What is not proposed: it depends on what is connected where, which Flight Deck's own pages set.
CONNECTIONS = re.compile(
    r'SERIAL\d_PROTOCOL|RC_PROTOCOLS|FLTMODE_CH|RC5_OPTION|MOT_PWM_TYPE|BATT_MONITOR|BATT_I2C_BUS|FRAME_CLASS|ESC_HW_POLES|'
    r'SERVO_FTW_POLES|GPS1?_TYPE|SCR_ENABLE|MOT_THST_HOVER|RNGFND\d_TYPE',
)


def said(text):
    for theirs, ours in WORDS.items():
        text = text.replace(theirs, ours)
    return text


def title(step):
    if step in TITLES:
        return TITLES[step]
    words = [NAMES.get(word, word) for word in step.split('_')[1:]]
    text = ' '.join(words)
    return text[0].upper() + text[1:]


def constant(change):
    """The value that is always the same, if there is one."""
    if not re.fullmatch(r"('\w+' in fc_parameters)?", change.get('if', '')):
        return None
    try:
        return float(change['New Value'])
    except ValueError:
        return None


def changes(step):
    every = {**step.get('forced_parameters', {}), **step.get('derived_parameters', {})}
    return [{
        'name': name, 'value': constant(change),
        'reason': '' if change['Change Reason'].startswith("'") else said(change['Change Reason']),
    } for name, change in every.items() if constant(change) is not None or not CONNECTIONS.fullmatch(name)]


def names(step):
    """The parameters Methodic Configurator shows at a step."""
    found = set()
    for template in TEMPLATES:
        file = SOURCE / 'vehicle_templates/ArduCopter' / template / f'{step}.param'
        if file.exists():
            found |= set(re.findall(r'^([A-Z0-9_]+)\s*,', file.read_text(), re.M))
    return sorted(found)


def link(step, kind):
    return {'text': said(step[f'{kind}_text']), 'url': step[f'{kind}_url']} if step.get(f'{kind}_url') else None


def links(step):
    """The step's links, each place once (a wiki link may also be its external tool)."""
    found = [one for kind in ('blog', 'wiki', 'external_tool') if (one := link(step, kind))]
    return [one for index, one in enumerate(found) if one['url'] not in [other['url'] for other in found[:index]]]


def scripts(step):
    return [{
        'url': file['source_url'], 'name': file['dest_local'],
    } for file in step.get('download_file', [])]


def main():
    data = json.loads((SOURCE / 'configuration_steps_ArduCopter.json').read_text())
    commit = subprocess.run(['git', '-C', CHECKOUT, 'rev-parse', 'HEAD'], check=True, capture_output=True, text=True)
    phases = [
        {'name': name, 'optional': phase.get('optional', False), 'start': phase['start'], 'steps': []}
        for name, phase in data['phases'].items() if 'start' in phase
    ]
    for file, step in data['steps'].items():
        ident = file.removesuffix('.param')
        number = int(ident.split('_')[0])
        phase = next(one for one in reversed(phases) if one['start'] <= number)
        note = step.get('instructions_popup', {}).get('msg', '')
        before = step.get('auto_changed_by') or ''
        phase['steps'].append({
            'id': ident, 'title': f'{number}. {title(ident)}', 'why': said(step['why']), 'now': said(step['why_now']),
            'need': int(step['mandatory_text'].split('%')[0]), 'note': said(note), 'before': said(before.split('. If you have not')[0]),
            'links': links(step),
            'scripts': scripts(step), 'changes': changes(step), 'params': names(ident),
            'pages': PAGES.get(ident[:2], []), 'rule': RULES.get(ident, ''),
        })
    for phase in phases:
        del phase['start']
    out = {'source': 'https://github.com/ArduPilot/MethodicConfigurator', 'commit': commit.stdout.strip(), 'phases': phases}
    (ROOT / 'apps/ui/src/wizard/copter.json').write_text(json.dumps(out, indent=1, ensure_ascii=False) + '\n')


main()
