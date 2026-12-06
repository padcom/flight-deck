// The made-up apm.pdef.xml of fixtures/, in the shape ArduPilot's xmlemit.py writes, read as the app reads a downloaded one.
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { controlOf, enumOptions } from './fields'
import { type Metadata, checkMeta, isMetadata, parseMetadata } from './metadata'
import { showStored } from './numberField'
import { viewOf } from './units'

const text = readFileSync(new URL('../fixtures/apm.pdef.xml', import.meta.url), 'utf8')

it('reads every parameter of the file once, the first group keeping a name', () => {
  const parsed = parseMetadata(text)

  expect(isMetadata(parsed) ? [...parsed.keys()] : parsed).toEqual([
    'RTL_ALT', 'FRAME_CLASS', 'ARMING_CHECK', 'ANGLE_MAX', 'BATT_CAPACITY', 'STAT_RUNTIME', 'SERVO_RATE',
  ])
})

const meta = parseMetadata(text) as Metadata

it('reads a number with its range, its unit and its long description, and shows it in the unit a person reads', () => {
  const rtl = meta.get('RTL_ALT') ?? {}

  expect(rtl).toMatchObject({ description: 'Return altitude', units: 'cm', min: 30, max: 300000, group: 'ArduCopter' })
  expect(rtl.longDescription).toBe('How high the vehicle climbs above home before it returns.\n0 keeps the current altitude.')
  expect(showStored(rtl.max ?? 0, { view: viewOf(rtl.units) })).toBe('3000')
  expect(controlOf(rtl)).toBe('number')
})

it('gives what a form needs: the control, the options, the flags, the warnings', () => {
  expect(meta.get('FRAME_CLASS')).toMatchObject({ rebootRequired: true, longDescription: 'The kind of frame & its motor count.' })
  expect(enumOptions(meta.get('FRAME_CLASS')?.values).map(option => option.label)).toEqual(['Undefined', 'Quad', 'Hexa', 'Octa'])
  expect([controlOf(meta.get('ARMING_CHECK')), controlOf(meta.get('FRAME_CLASS'))]).toEqual(['bits', 'enum'])
  expect(meta.get('STAT_RUNTIME')).toMatchObject({ readOnly: true, group: 'STAT' })
  expect(meta.get('ANGLE_MAX')).toMatchObject({ user: 'advanced', increment: 10 })
  expect(checkMeta(meta.get('SERVO_RATE'), 500)).toEqual({ code: 'range', min: 25, max: 400, units: 'Hz' })
})
