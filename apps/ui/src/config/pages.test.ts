// The page trees of specs/pages.json and their conditions.
import { expect, it } from 'vitest'
import { PAGES, type VehicleFacts, isShown, navTree, pageById, shownPages, viewOf } from './pages'
import { specOf } from './specs'

/**
 * A vehicle of a MAV_TYPE with these parameters.
 *
 * @param type its MAV_TYPE, or null for none heard
 * @param names its parameters
 * @returns the facts
 */
function vehicle(type: number | null, ...names: string[]): VehicleFacts {
  const set = new Set(names)

  return { type, has: name => set.has(name) }
}

/** A quadcopter of today. */
const QUAD = vehicle(2, 'FRAME_CLASS', 'COMPASS_PRIO1_ID')

it('has unique ids, each under its own view, and parents that are pages of the same view listed before their children', () => {
  const ids = PAGES.map(page => page.id)
  expect(new Set(ids).size).toBe(ids.length)

  for (const page of PAGES.filter(p => p.parent !== undefined)) {
    const parent = pageById(page.parent)
    expect(parent && viewOf(parent.id) === viewOf(page.id) && ids.indexOf(parent.id) < ids.indexOf(page.id)).toBe(true)
  }
})

it('lists Copter\'s pages in Config, and Plane\'s, Rover\'s and the tracker\'s tuning for those', () => {
  expect(shownPages('config', QUAD).map(page => page.id)).toEqual([
    'config.geofence',
    'config.basic-tuning-copter',
    'config.extended-tuning',
    'config.mavftp',
    'config.user-params',
    'config.full-parameter-list',
    'config.planner',
    'config.shortcuts',
    'config.actions',
  ])
  const tuning = (type: number) => shownPages('config', vehicle(type)).map(page => page.screen).slice(0, 2)
  expect(tuning(1)).toEqual(['ConfigArduplane', 'ConfigArducopter'])
  expect(tuning(10)).toEqual(['ConfigArdurover', 'MavFTPUI'])
  expect(tuning(5)).toEqual(['ConfigAntennaTracker', 'MavFTPUI'])
})

it('chooses the compass and frame pages by the parameters, and the heli page by the helicopter', () => {
  const ids = (facts: VehicleFacts) => shownPages('setup', facts).map(page => page.id)
  expect(ids(QUAD)).toEqual(expect.arrayContaining(['setup.frame-type', 'setup.compass']))
  expect(ids(QUAD)).not.toEqual(expect.arrayContaining(['setup.frame-type-legacy']))
  expect(ids(vehicle(2, 'FRAME'))).toEqual(expect.arrayContaining(['setup.frame-type-legacy', 'setup.compass-legacy']))
  expect(ids(vehicle(4, 'FRAME_CLASS'))).toEqual(expect.arrayContaining(['setup.heli-setup']))
  expect(ids(QUAD)).not.toEqual(expect.arrayContaining(['setup.heli-setup']))
})

it('shows the initial tune to a Copter and to a QuadPlane (Q_FRAME_CLASS: Q_ENABLE is on), not to a plain Plane', () => {
  const tune = pageById('setup.initial-tune-parameters')!
  expect([QUAD, vehicle(1, 'Q_FRAME_CLASS'), vehicle(1), vehicle(null)].map(v => isShown(tune, v)))
    .toEqual([true, true, false, false])
  expect(isShown({ id: 'x.y', title: '', screen: '', when: { hasAnyParam: ['A', 'B'] } }, vehicle(null, 'B'))).toBe(true)
})

it('makes the navigation\'s tree: the groups with their pages under them, a page without a parent at the top', () => {
  const tree = navTree(shownPages('setup', QUAD), page => page.title)
  expect(tree.map(node => node.label)).toEqual([
    'Before First Use', 'Install Firmware', 'Mandatory Hardware', 'Optional Hardware', 'Advanced',
  ])
  expect(tree[2]?.children?.map(node => node.label).slice(0, 3)).toEqual(['Frame Type', 'Accel Calibration', 'Compass'])
})

it('begins Setup with what comes before the first use, for a vehicle that can be armed', () => {
  const first = (type: number | null) => shownPages('setup', vehicle(type))[0]?.id
  expect([1, 2, 4, 10, 12].map(type => first(type))).toEqual(Array.from({ length: 5 }, () => 'setup.first-use'))
  expect([first(null), first(5)]).toEqual(['setup.install-firmware', 'setup.install-firmware'])
})

it('finds the spec of a screen whatever the case of its file name', () => {
  expect(specOf('ConfigHWESP8266')?.name).toBe('ConfigHWesp8266')
})

it('lists Channel Actions, which Mission Planner has not, after Flight Modes', () => {
  const ids = shownPages('setup', QUAD).map(page => page.id)
  expect(ids[ids.indexOf('setup.flight-modes') + 1]).toBe('setup.channel-actions')
})
