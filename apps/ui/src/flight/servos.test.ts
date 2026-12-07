// What the Servo view keeps.
import { expect, it } from 'vitest'
import { keptServos, servoOf } from './servos'

it('keeps the names and the ends of outputs', () => {
  localStorage.clear()
  const kept = keptServos(localStorage)
  expect(servoOf(kept.value, 'servo5')).toEqual({ name: '', low: 1100, high: 1900 })
  localStorage.setItem('flight-deck:servos', JSON.stringify({ servo5: { name: 'Hook', low: 'x', high: 1 } }))
  expect(keptServos(localStorage).value).toEqual({})
  const hook = { name: 'Hook', low: 1000, high: 2000 }
  localStorage.setItem('flight-deck:servos', JSON.stringify({ servo5: hook }))
  expect(servoOf(keptServos(localStorage).value, 'servo5')).toEqual(hook)
})
