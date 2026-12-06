// The design tokens of tokens.css as values, for code that draws on a canvas (the HUD, map layers, charts): it can't read CSS
// custom properties cheaply in every frame. The same names, camel-cased, and the same values: tokens.ts.test.ts checks that
// the two agree, so a change is made in both or the test fails. Sizes are in CSS pixels (a rem is 16 px).

/** The colours, as `#rrggbb`: what each means is written in tokens.css. */
export const COLOR = {
  bg: '#0a0f14',
  surface: '#111921',
  surfaceRaised: '#18222c',
  text: '#e8eef4',
  textMuted: '#a9b8c5',
  border: '#25323e',
  borderStrong: '#60728a',
  accent: '#56d9f2',
  accentSoft: '#123440',
  onAccent: '#06222b',
  ok: '#62e3a6',
  okSoft: '#123327',
  warn: '#ffb54a',
  warnSoft: '#3a2a10',
  error: '#ff7a70',
  errorSoft: '#3f1a1a',
  route: '#ee82f5',
  textDim: '#8fa0ae',
  onWarn: '#241600',
  onError: '#2a0806',
  warnProgress: '#ffd08a',
  errorProgress: '#ffb0a9',
  accentHover: '#8fe7f7',
  map: '#10171e',
} as const

/** The colours of the display (HUD): the sky and the ground. */
export const HUD = {
  sky: '#2c6e9b',
  ground: '#6b4a2b',
} as const

/** The spacing steps (px): a 4 px step. */
export const SPACE = {
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  7: 28,
  8: 32,
} as const

/** The two typefaces, as a CSS font list (a canvas's `font` takes it as it is). */
export const FONT = {
  body: '\'IBM Plex Sans\', system-ui, sans-serif',
  mono: '\'IBM Plex Mono\', ui-monospace, \'SF Mono\', Menlo, Consolas, monospace',
} as const

/** The type scale (px). */
export const FONT_SIZE = {
  'label': 11,
  'rail': 11.5,
  'section': 12,
  'sm': 12.48,
  'md': 14,
  'value-sm': 13,
  'value': 16,
  'lg': 20,
  'card': 21,
  'title': 24,
  'xl': 26,
  '2xl': 30,
  'hero': 42,
} as const

/** The radii (px): small things, controls, panels. */
export const RADIUS = {
  sm: 2,
  md: 4,
  lg: 5,
} as const

/** The layout (px): the rail's width and the top bar's height. */
export const LAYOUT = {
  railWidth: 76,
  topbarHeight: 64,
} as const

/** The one height of every control and pressable row, tables included (px). */
export const CONTROL_HEIGHT = 44
