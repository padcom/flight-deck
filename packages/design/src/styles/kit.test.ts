// @vitest-environment node
// kit.css is made of the tokens and nothing else: in every property that takes a colour the value is a `var()`, a
// `color-mix()` of them, or a keyword that is no colour of its own (`transparent`, `currentcolor`, `none`); every token
// it uses exists in tokens.css (a misspelt `var(--color-acent)` would silently draw nothing); and an invalid field is
// still red under the pointer.
import { expect, it } from 'vitest'
import { STYLESHEETS, read } from '../testing/stylesheets'

/** The properties whose value can be, or contain, a colour. */
const COLOUR_PROPERTIES = new Set([
  'color',
  'background',
  'background-color',
  'border',
  'border-color',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'outline',
  'outline-color',
  'accent-color',
  'fill',
  'stroke',
  'box-shadow',
  'text-shadow',
  'text-decoration',
  'text-decoration-color',
  'caret-color',
])

/** What may stand in a colour property besides `var()` and `color-mix()`: no colour of its own, or a width or a style. */
const NEUTRAL_WORDS = 'transparent|currentcolor|none|inherit|initial|solid|dashed|dotted|in|srgb|inset|underline|line-through'
const NEUTRAL = new RegExp(String.raw`\b(?:${NEUTRAL_WORDS})\b|-?[\d.]+(?:px|%|rem|em)?`, 'giu')

/**
 * What is left of a colour property's value once the tokens and the neutral words are taken out: a colour that was
 * written out (`white`, `#fff`, `oklch(…)`, `color(display-p3 …)`), if there is one.
 *
 * @param value the value of the property
 * @returns what remains
 */
function written(value: string): string {
  // Only the wrapper of a color-mix() goes: what it mixes is checked like any other value.
  return value
    .replaceAll(/var\([^)]*\)/gu, '')
    .replaceAll('color-mix(', '')
    .replaceAll(NEUTRAL, '')
    .replaceAll(/[\s,()]+/gu, ' ')
    .trim()
}

/**
 * The colour values of a stylesheet that are not made of tokens.
 *
 * @param css the stylesheet, without comments
 * @returns each offending declaration
 */
function untokenised(css: string): string[] {
  const declarations = [...css.matchAll(/(?<property>[\w-]+)\s*:\s*(?<value>[^;{}]+);/gu)]
  const parts = declarations.map(declaration => declaration.groups as Record<string, string>)

  return parts
    .filter(({ property, value }) => COLOUR_PROPERTIES.has(property ?? '') && written(value ?? '') !== '')
    .map(({ property, value }) => `${property}: ${value}`)
}

const kit = read('kit.css')
const defined = new Set([...read('tokens.css').matchAll(/(?<name>--[\w-]+)\s*:/gu)].map(match => match.groups?.name))

it('the guard on colours: lets through what is made of tokens, and the neutral keywords', () => {
  const fine = 'a { color: var(--color-text); background: color-mix(in srgb, var(--color-accent) 12%, var(--color-surface)); }'
  const edges = 'b { border: 1px solid currentcolor; outline: 2px solid var(--color-accent); background: none; border: 0; }'

  expect(untokenised(`${fine} ${edges}`)).toEqual([])
})

it('the guard on colours: stops a colour that is written out, in any notation', () => {
  const bad = [
    'color: white',
    'background: #fff',
    'color: #FFFFFF80',
    'border: 1px solid black',
    'color: rgb(0 0 0)',
    'color: hsl(0 0% 0%)',
    'color: oklch(60% 0.1 200)',
    'color: lab(50 20 20)',
    'color: hwb(200 10% 10%)',
    'color: color(display-p3 1 0 0)',
    'background: color-mix(in srgb, red 50%, var(--color-bg))',
    'outline: 2px solid rebeccapurple',
  ]

  for (const declaration of bad) {
    expect(untokenised(`a { ${declaration}; }`), declaration).toHaveLength(1)
  }
})

/** Custom properties that a component sets itself, not tokens: SplitPane.vue puts the first pane's size in `--split`. */
const LOCAL = new Set(['--split', '--hold-ms'])

// Every stylesheet but the tokens and the font faces (README.md, "Values live in one place").
it.each(STYLESHEETS)('%s writes no colour out', name => {
  expect(untokenised(read(name))).toEqual([])
})

it.each(STYLESHEETS)('%s uses only tokens that tokens.css defines', name => {
  const used = [...read(name).matchAll(/var\((?<name>--[\w-]+)/gu)].map(match => match.groups?.name)

  expect(used.filter(token => !defined.has(token) && !LOCAL.has(token ?? ''))).toEqual([])
})

it('finds the stylesheets to check', () => {
  expect(STYLESHEETS).toEqual(expect.arrayContaining(['kit.css', 'surfaces.css', 'dialog.css']))
})

it('kit.css, the select: draws its chevron with its right edge 12 px from the border, as far as the text is on the left', () => {
  expect(kit).toContain('background-position: calc(100% - 17px) 50%, calc(100% - 12px) 50%')
  expect(kit).toContain('background-size: 5px 5px, 5px 5px')
})

it('kit.css: is made of tokens (the check above finds them)', () => {
  expect([...kit.matchAll(/var\(--/gu)].length).toBeGreaterThan(10)
})

it('kit.css: keeps an invalid field red under the pointer (the hover rule is more specific than `.invalid` alone)', () => {
  const rule = /(?<selectors>[^{}]+)\{(?<body>[^{}]*)\}/gu
  const red = [...kit.matchAll(rule)].filter(m => m.groups?.body?.includes('border-color: var(--color-error)'))
  const selectors = red.flatMap(m => (m.groups?.selectors ?? '').split(',').map(s => s.trim()))

  expect(selectors).toContain('.kit-input.invalid')
  expect(selectors).toContain('.kit-input.invalid:hover:not(:disabled)')
  // And it comes after the hover rule that would otherwise win.
  expect(kit.indexOf('.kit-input.invalid:hover')).toBeGreaterThan(kit.indexOf('.kit-input:hover'))
})

it('dialog.css: keeps the empty live region rendered: clipped away, never display: none or visibility: hidden', () => {
  const rule = /\.safety-tapped:empty\s*\{(?<body>[^{}]*)\}/u.exec(read('dialog.css'))?.groups?.body ?? ''

  expect(rule).toContain('clip-path')
  expect(rule).not.toMatch(/display\s*:\s*none|visibility\s*:\s*hidden/u)
})
