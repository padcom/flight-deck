// The values the Quick view can show: each has words, a dash while unknown, and what the vehicle says.
import { expect, it } from 'vitest'
import { unknownVehicle } from '../backend/vehicle'
import { i18n } from '../i18n'
import { QUICK_FIELDS, fieldText, quickField } from './fields'

/**
 * What a value says of a vehicle.
 *
 * @param id the value
 * @param state what is known of the vehicle
 * @returns the text
 */
function said(id: string, state: Partial<ReturnType<typeof unknownVehicle>>): string {
  return fieldText(quickField(id)!, { ...unknownVehicle(), ...state })
}

it('has words for every value and group, and no two of a name', () => {
  const { te } = i18n.global
  for (const field of QUICK_FIELDS) {
    expect([te(field.labelKey), te(`flight.fieldGroup.${field.group}`)], field.id).toEqual([true, true])
  }
  expect(new Set(QUICK_FIELDS.map(field => field.id)).size).toBe(QUICK_FIELDS.length)
})

it('shows a dash for every value of a vehicle never heard from', () => {
  expect(QUICK_FIELDS.filter(field => fieldText(field, unknownVehicle()) !== '—')).toEqual([])
})

it('shows what the vehicle says', () => {
  const position = { lat: 52, lon: 21, altMsl: 130, altRel: 20.126, vn: 0, ve: 0, vd: 0, heading: null, at: 0 }
  const home = { lat: 53, lon: 21, alt: 100, at: 0 }
  expect(said('altitude', { position })).toBe('20.13')
  expect(said('homeBearing', { position, home })).toBe('0')
  expect(said('homeBearing', { position: { ...position, lat: 53, lon: 20 }, home })).toBe('90')
  expect(said('power', { battery: { voltage: 12, current: 10, remaining: null, at: 0 } })).toBe('120')
  expect(said('power', { battery: { voltage: 12, current: null, remaining: null, at: 0 } })).toBe('—')
  expect(said('rc2', { rc: { channels: [1500, 1600], rssi: -1, at: 0 } })).toBe('1,600')
  expect(said('rssi', { rc: { channels: [], rssi: -1, at: 0 } })).toBe('—')
  expect(said('wpDist', { values: { wpDist: 12.6 } })).toBe('13')
  expect(said('timeInAir', { values: { timeInAir: 725.9 } })).toBe('12:05')
})
