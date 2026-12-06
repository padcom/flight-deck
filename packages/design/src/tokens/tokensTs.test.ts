// @vitest-environment node
// tokens.ts has the values of tokens.css: a value changed in one and not in the other fails here, and so does a colour added to
// tokens.css and not to tokens.ts.
import { expect, it } from 'vitest'
import { readRaw } from '../testing/stylesheets'
import { COLOR, CONTROL_HEIGHT, FONT, FONT_SIZE, HUD, LAYOUT, RADIUS, SPACE } from './tokens'

const css = readRaw('tokens.css').replaceAll(/\/\*[^]*?\*\//gu, '')
const found = [...css.matchAll(/(?<name>--[\w-]+)\s*:\s*(?<value>[^;]+);/gu)]
const tokens = new Map(found.map(match => [String(match.groups?.name), String(match.groups?.value).trim()]))

/**
 * A camel-cased name as tokens.css writes it.
 *
 * @param name the name in tokens.ts (`surfaceRaised`, `value-sm`)
 * @returns the name in kebab case (`surface-raised`)
 */
function kebab(name: string): string {
  return name.replaceAll(/[A-Z]/gu, letter => `-${letter.toLowerCase()}`)
}

/**
 * A size of tokens.css in CSS pixels.
 *
 * @param value `14px` or `0.875rem`
 * @returns the pixels
 */
function pixels(value: string | undefined): number {
  const size = Number.parseFloat(value ?? '')

  return value?.endsWith('rem') ? size * 16 : size
}

it('has every colour of tokens.css, with the same value', () => {
  const colours = [...tokens.keys()].filter(name => name.startsWith('--color-'))

  expect(Object.keys(COLOR).map(name => `--color-${kebab(name)}`).sort()).toEqual(colours.sort())

  for (const [name, value] of Object.entries(COLOR)) {
    expect(tokens.get(`--color-${kebab(name)}`), name).toBe(value)
  }
})

it('has the colours of the display', () => {
  for (const [name, value] of Object.entries(HUD)) {
    expect(tokens.get(`--hud-${name}`), name).toBe(value)
  }
})

it('has the spacing steps, the radii and the layout sizes in pixels', () => {
  for (const [step, value] of Object.entries(SPACE)) {
    expect(pixels(tokens.get(`--space-${step}`)), step).toBe(value)
  }

  for (const [name, value] of Object.entries(RADIUS)) {
    expect(pixels(tokens.get(`--radius-${name}`)), name).toBe(value)
  }
  expect(pixels(tokens.get('--rail-width'))).toBe(LAYOUT.railWidth)
  expect(pixels(tokens.get('--topbar-height'))).toBe(LAYOUT.topbarHeight)
})

it('has the type: the two faces and every size of the scale in pixels', () => {
  expect([tokens.get('--font-body'), tokens.get('--font-mono')]).toEqual([FONT.body, FONT.mono])
  const sizes = [...tokens.keys()].filter(name => name.startsWith('--font-size-'))

  expect(Object.keys(FONT_SIZE).map(name => `--font-size-${name}`).sort()).toEqual(sizes.sort())

  for (const [name, value] of Object.entries(FONT_SIZE)) {
    expect(pixels(tokens.get(`--font-size-${name}`)), name).toBeCloseTo(value, 5)
  }
})

it('has the one control height', () => {
  expect(pixels(tokens.get('--control-height'))).toBe(CONTROL_HEIGHT)
})
