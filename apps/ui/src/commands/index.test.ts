// The catalogue: every command registered once, and what the asking dialogs start from.
import { expect, it } from 'vitest'
import { choicesOf, prefillOf } from './index'
import { testContext, testRegistry } from './testing'

// The calibrations' commands are listed in calibration.test.ts.
/** Every command of the app. */
const IDS = [
  'app.palette',
  'app.shortcuts',
  'area.clear',
  'area.done',
  'bluetooth.setup',
  'can.read',
  'can.restart',
  'can.start',
  'can.stop',
  'can.write',
  'cubeid.start',
  'cubeid.stop',
  'esp.load',
  'esp.save',
  'fence.circle',
  'fence.polygon',
  'fence.read',
  'fence.write',
  'firmware.cancel',
  'firmware.file',
  'firmware.find',
  'firmware.install',
  'flow.start',
  'flow.stop',
  'ftp.choose',
  'ftp.download',
  'ftp.folder',
  'ftp.folder.ask',
  'ftp.open',
  'ftp.refresh',
  'ftp.remove',
  'ftp.rename',
  'ftp.rename.ask',
  'ftp.stop',
  'ftp.upload',
  'joystick.start',
  'joystick.stop',
  'keys.export',
  'keys.import',
  'keys.reset',
  'keys.resetAll',
  'keys.set',
  'link.connect',
  'link.connect-sim',
  'link.connect.ask',
  'link.disconnect',
  'link.ports',
  'mission.add',
  'mission.addOnMap',
  'mission.altitudes',
  'mission.altitudes.ask',
  'mission.circle',
  'mission.circle.ask',
  'mission.clear',
  'mission.delete',
  'mission.duplicate',
  'mission.import',
  'mission.load',
  'mission.moveDown',
  'mission.moveUp',
  'mission.read',
  'mission.redo',
  'mission.reverse',
  'mission.save',
  'mission.undo',
  'mission.write',
  'motor.stop',
  'motor.test',
  'nav.config',
  'nav.flight',
  'nav.page',
  'nav.plan',
  'nav.setup',
  'params.compare',
  'params.compareDefaults',
  'params.discard',
  'params.download',
  'params.focus',
  'params.initialTune',
  'params.load',
  'params.own',
  'params.pane',
  'params.save',
  'params.search',
  'params.write',
  'plan.layer',
  'polygon.draw',
  'polygon.import',
  'polygon.save',
  'polygon.toFence',
  'preflight.add',
  'preflight.remove',
  'preflight.tick',
  'preflight.untick',
  'quick.choose',
  'quick.reset',
  'quick.set',
  'quick.size',
  'quick.size.ask',
  'rally.draw',
  'rally.read',
  'rally.write',
  'rtk.start',
  'rtk.stop',
  'scripting.restart',
  'scripting.stop',
  'settings.set',
  'sik.copy',
  'sik.load',
  'sik.reset',
  'sik.save',
  'survey.camera',
  'survey.camera.ask',
  'survey.grid',
  'survey.grid.ask',
  'terminal.close',
  'terminal.open',
  'terminal.send',
  'tracker.start',
  'tracker.stop',
  'vehicle.altitude',
  'vehicle.altitude.ask',
  'vehicle.arm',
  'vehicle.calibrateBaro',
  'vehicle.calibrateGyro',
  'vehicle.continue',
  'vehicle.disarm',
  'vehicle.emergencyStop',
  'vehicle.gimbal',
  'vehicle.gimbal.ask',
  'vehicle.goto',
  'vehicle.goto.ask',
  'vehicle.homeHere',
  'vehicle.look',
  'vehicle.look.ask',
  'vehicle.lookAhead',
  'vehicle.missionCurrent',
  'vehicle.missionCurrent.ask',
  'vehicle.missionRestart',
  'vehicle.missionStart',
  'vehicle.mode',
  'vehicle.pause',
  'vehicle.picture',
  'vehicle.reboot',
  'vehicle.relay',
  'vehicle.select',
  'vehicle.servo',
  'vehicle.speed',
  'vehicle.speed.ask',
  'vehicle.takeoff',
  'vehicle.takeoff.ask',
  'view.dock',
  'view.popOut',
  'view.reset',
  'view.resize',
]

it('registers every user action of Flight Data, the Flight Planner, Setup and Config', () => {
  const ids = testRegistry(testContext()).registry.list().map(c => c.id).filter(id => !id.startsWith('cal.'))
  expect(ids.toSorted()).toEqual(IDS)
})

it('starts the dialogs from the values used last time, over the defaults', () => {
  const { registry } = testRegistry(testContext())
  const takeoff = registry.get('vehicle.takeoff')!
  expect(prefillOf(takeoff, {})).toEqual({ altitude: 10 })
  expect(prefillOf(takeoff, { altitude: 30 })).toEqual({ altitude: 30 })
  expect(prefillOf(registry.get('link.connect')!, {})).toEqual({ kind: 'udp', host: '0.0.0.0', port: 14_550, baud: 115_200 })
  expect(prefillOf(registry.get('link.disconnect')!, {})).toEqual({})
})

it('starts a serial port that is gone from the first one there is, and keeps one that is there', () => {
  const connect = testRegistry(testContext()).registry.get('link.connect')!
  const choices = { path: [{ value: '/dev/cu.usbmodem1', label: '' }, { value: '/dev/cu.usbmodem2', label: '' }] }
  expect(prefillOf(connect, { kind: 'serial', path: '/dev/cu.gone' }, choices)).toMatchObject({ path: '/dev/cu.usbmodem1' })
  expect(prefillOf(connect, { kind: 'serial', path: '/dev/cu.usbmodem2' }, choices)).toMatchObject({ path: '/dev/cu.usbmodem2' })
  expect(prefillOf(connect, { kind: 'serial', path: '/dev/ttyS9' }, { path: [] })).toMatchObject({ path: '/dev/ttyS9' })
})

it('offers choices only to the dialogs that have them', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  expect(choicesOf(registry.get('vehicle.takeoff')!, ctx)).toEqual({})
  ctx.serialPorts.value = [{ path: '/dev/cu.usbmodem1' }]
  await expect(choicesOf(registry.get('link.connect')!, ctx)).resolves.toMatchObject({ path: [{ value: '/dev/cu.usbmodem1' }] })
})
