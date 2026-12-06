// The frame path's drawing: the frame's values written into the HUD's SVG over what the model drew, the rest left alone.
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import Hud from '../components/Hud.vue'
import { withI18n } from '../testing/testing'
import { drawHudFrame, headingText } from './frame'
import { hudModel } from './model'

const FLYING = hudModel({
  armed: true,
  mode: 'AUTO',
  heartbeatAgeMs: 100,
  attitude: { roll: 5, pitch: 3, ageMs: 100 },
  speed: { groundspeed: 8, climb: 0.5, heading: 90, ageMs: 100 },
  position: { relativeAltitude: 60, ageMs: 100 },
})

it('writes the frame\'s roll, pitch and numbers into the HUD, and leaves what it doesn\'t know as the model drew it', () => {
  const wrapper = mount(Hud, { ...withI18n, props: { model: FLYING } })
  drawHudFrame(wrapper.element, { seq: 1, roll: -12.5, pitch: 2, speed: 9.25, heading: 359.6 })
  expect(wrapper.findAll('.horizon g').map(g => g.attributes('transform')))
    .toEqual(['rotate(12.5 210 145)', 'translate(0 10)'])
  expect(wrapper.findAll('text.number').map(text => text.text())).toEqual(['9.3', '60', '000°'])
})

it('keeps the text node Vue made, so the model\'s next change shows', async () => {
  const wrapper = mount(Hud, { ...withI18n, props: { model: FLYING } })
  drawHudFrame(wrapper.element, { seq: 1, altitude: 75 })
  expect(wrapper.find('[data-hud="altitude"]').text()).toBe('75')
  await wrapper.setProps({ model: hudModel(undefined) })
  expect(wrapper.find('[data-hud="altitude"]').text()).toBe('—')
})

it('shows a heading in three digits, wrapped', () => {
  expect([0, 7.4, 90, 359.6, -10].map(headingText)).toEqual(['000°', '007°', '090°', '000°', '350°'])
})
