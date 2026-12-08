import { expect, it } from 'vitest'
import { FIRST_FORM, formSetting, readSurveyFile, surveyArgs, surveyFile, surveyOf, withCamera } from './surveyForm'

const POLYGON = [{ lat: 52, lon: 21 }, { lat: 52.001, lon: 21 }, { lat: 52.001, lon: 21.001 }, { lat: 52, lon: 21.001 }]

it('takes a camera, its lines and how much ground its pixels show', () => {
  const form = withCamera(FIRST_FORM, 'Sony A6000')
  expect(form.numbers).toMatchObject({ focal: 20, sensorWidth: 23.5, sensorHeight: 15.6 })
  const survey = surveyOf(POLYGON, form)
  expect(survey.spacing).toBeCloseTo(23.5 * 50 / 20 * 0.35)
  expect(survey.resolution).toBeCloseTo(0.979, 3)
  expect(survey.pictures).toBeGreaterThan(10)
  expect(survey.seconds).toBeCloseTo(survey.distance / 5)
  expect(survey.footprint!.map(Math.round)).toEqual([59, 39])
  expect([survey.shutter, Math.round(survey.turn), survey.footprints]).toEqual([1021, 5, []])
  expect(surveyOf(POLYGON, { ...form, footprints: true }).footprints.length).toBeGreaterThan(10)
  expect(surveyOf(POLYGON, { ...form, camera: 'own' }).resolution).toBeCloseTo(0.979, 3)
})

it('makes one of so many metres, with no pictures', () => {
  expect(surveyOf(POLYGON, withCamera(FIRST_FORM, 'none'))).toMatchObject({
    spacing: 30, pictures: 0, resolution: null, footprint: null, shutter: null,
  })
})

it('has none without a polygon, and reads only a form that is one', () => {
  expect(surveyOf([], FIRST_FORM)).toMatchObject({ route: [], lines: 0 })
  expect(formSetting(JSON.parse(JSON.stringify(FIRST_FORM)))).toEqual(FIRST_FORM)
  expect([null, 3, {}, { ...FIRST_FORM, numbers: {} }].map(formSetting)).toEqual([undefined, undefined, undefined, undefined])
})

it('is kept in a file, and told to the command', () => {
  const form = { ...FIRST_FORM, cross: true }
  expect(readSurveyFile(surveyFile(POLYGON, form))).toEqual({ polygon: POLYGON, form })
  expect([readSurveyFile('{'), readSurveyFile('{"file":1}')]).toEqual([null, null])
  expect(surveyArgs(form)).toMatchObject({ altitude: 50, cross: true, speed: 0, overlap: 75, start: 'any' })
  expect(surveyArgs({ ...form, setSpeed: true, camera: 'none' })).toMatchObject({ speed: 5, spacing: 30 })
})

it('makes one of a wall, for a camera or by metres', () => {
  const form = { ...withCamera(FIRST_FORM, 'Sony A6000'), wall: true }
  const survey = surveyOf(POLYGON.slice(0, 2), form)
  // (15 m away; the overlaps are 65% along the wall and 75% up it)
  expect(survey.footprint!.map(side => Number(side.toFixed(1)))).toEqual([17.6, 11.7])
  expect([survey.lines, Math.round(survey.area / 10)]).toEqual([7, 223])
  expect(surveyArgs(form)).toMatchObject({ distance: 15, side: 'left', height: 20, slope: 90 })
  expect(surveyArgs(form).trigger).toBeCloseTo(6.17, 2)
  expect(surveyArgs(form)).not.toHaveProperty('altitude')
  expect(surveyArgs({ ...form, camera: 'none', setSpeed: true })).toMatchObject({ step: 5, trigger: 0, speed: 5 })
})
