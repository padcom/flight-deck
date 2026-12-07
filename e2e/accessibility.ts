/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
// What keeps people from using a page (R13): controls without a name, text that can't be told from what is behind it, and things
// to click that the keyboard doesn't reach. The names are as Chromium computes them.
import type { CDPSession, Page } from '@playwright/test'

/** The roles of controls. */
const CONTROLS = new Set([
  'button',
  'link',
  'textbox',
  'searchbox',
  'checkbox',
  'radio',
  'combobox',
  'listbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'menuitem',
  'option',
  'dialog',
  'img',
  'image',
])

/** A node of the accessibility tree. */
interface Node {
  ignored: boolean
  role?: { value: string }
  name?: { value: string }
  backendDOMNodeId?: number
}

/** Text on a page. */
interface Text {
  html: string
  color: string
  size: number
  weight: number
  /** What is behind it, from itself outwards: each one's colour and picture. */
  layers: { color: string, image: string }[]
}

/** A colour: red, green, blue (0 to 255), and how much it covers (0 to 1). */
type Colour = [number, number, number, number]

/** What nobody is to read or use: what is off, drawings, and what only a screen reader has. */
const OFF = '[disabled], [aria-disabled="true"], [inert], svg, svg *, .visually-hidden'

/** What the keyboard reaches, and what only repeats it for the mouse. */
const REACHED = [
  'a[href], button, input, select, textarea, summary, label, [tabindex], [role="option"], [role="menuitem"], canvas',
  '[aria-hidden="true"]',
].join(', ')

/**
 * A control without a name, described.
 *
 * @param session the page's tools
 * @param node the control
 * @returns what it is; nothing for Dockview's arrow, which is its own to name
 */
async function describe(session: CDPSession, node: Node): Promise<string[]> {
  const { outerHTML } = await session.send('DOM.getOuterHTML', { backendNodeId: node.backendDOMNodeId! })

  return outerHTML.includes('dv-svg') ? [] : [`no name: ${node.role!.value} ${outerHTML.slice(0, 160)}`]
}

/**
 * Whether a node is a control without a name.
 *
 * @param node the node
 * @returns true when it is
 */
function isNameless(node: Node): boolean {
  const [role, name] = [node.role, node.name].map(one => one?.value.trim() ?? '') as [string, string]

  return !node.ignored && CONTROLS.has(role) && name === ''
}

/**
 * The controls of a page that have no name.
 *
 * @param page the page
 * @returns what they are
 */
async function nameless(page: Page): Promise<string[]> {
  const session = await page.context().newCDPSession(page)
  const { nodes } = await session.send('Accessibility.getFullAXTree') as unknown as { nodes: Node[] }
  const found = await Promise.all(nodes.filter(isNameless).map(node => describe(session, node)))
  await session.detach()

  return found.flat()
}

/**
 * The text of a page. (What runs in the page uses nothing from here.)
 *
 * @param page the page
 * @returns the text
 */
function textsOf(page: Page): Promise<Text[]> {
  return page.evaluate(off => {
    const says = (one: Element): boolean => [...one.childNodes].some(node => node.nodeType === 3 && node.textContent!.trim())
    const seen = (one: Element): boolean => one.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      && one.getBoundingClientRect().width > 1
    const layersOf = (one: Element | null): Text['layers'] => {
      if (one === null) {
        return []
      }
      const { backgroundColor, backgroundImage } = getComputedStyle(one)

      return [{ color: backgroundColor, image: backgroundImage }, ...layersOf(one.parentElement)]
    }
    const all = [...document.querySelectorAll('body *')].filter(one => says(one) && seen(one) && one.closest(off) === null)

    return all.map(one => {
      const { color, fontSize, fontWeight } = getComputedStyle(one)

      return {
        html: one.outerHTML.slice(0, 160), color, size: parseFloat(fontSize), weight: Number(fontWeight), layers: layersOf(one),
      }
    })
  }, OFF)
}

/**
 * A colour, as a computed style has it.
 *
 * @param css the colour: `rgb(…)`, `rgba(…)` or `color(srgb …)`
 * @returns the colour
 */
function colour(css: string): Colour {
  const [r, g, b, a = 1] = css.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gu)!.map(Number) as Colour
  const most = css.startsWith('color(srgb') ? 255 : 1

  return [r * most, g * most, b * most, a]
}

/**
 * A colour over another.
 *
 * @param top the one
 * @param under the other, which covers everything
 * @returns the colour seen
 */
function over(top: Colour, under: Colour): Colour {
  const mix = (i: number): number => top[i]! * top[3] + under[i]! * (1 - top[3])

  return [mix(0), mix(1), mix(2), 1]
}

/**
 * How light a colour is, as WCAG has it.
 *
 * @param of the colour
 * @returns 0 to 1
 */
function light(of: Colour): number {
  const linear = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  const [r, g, b] = of.map(value => linear(value / 255)) as Colour

  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/**
 * The colours of a gradient.
 *
 * @param image the gradient, or `none`
 * @returns the colours (what is clear is none)
 */
function stopsOf(image: string): Colour[] {
  return (image.match(/(?:rgba?|color)\([^)]*\)/gu) ?? []).map(colour).filter(stop => stop[3] > 0)
}

/**
 * The colours behind text.
 *
 * @param layers what is behind it
 * @returns the colours: every one of a gradient
 */
function behind(layers: Text['layers']): Colour[] {
  const [layer, ...rest] = layers
  if (layer === undefined) {
    return [[255, 255, 255, 1]]
  }
  const own = colour(layer.color)
  const under = (own[3] === 1 ? [own] : behind(rest).map(one => over(own, one)))
  const stops = stopsOf(layer.image)

  return stops.length === 0 ? under : under.flatMap(one => stops.map(stop => over(stop, one)))
}

/**
 * Text that can't be told from what is behind it (WCAG AA).
 *
 * @param text the text
 * @returns what is wrong, if it can't
 */
function faint(text: Text): string[] {
  const ratios = behind(text.layers).map(back => {
    const [one, other] = [light(over(colour(text.color), back)), light(back)]

    return (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05)
  })
  const ratio = Math.min(...ratios)
  const large = text.size >= (text.weight >= 700 ? 18.66 : 24)

  return ratio < (large ? 3 : 4.5) ? [`contrast ${ratio.toFixed(2)}: ${text.html}`] : []
}

/**
 * What can be clicked on a page but not reached by the keyboard, and the ids it has twice.
 *
 * @param page the page
 * @returns what is wrong
 */
function unreached(page: Page): Promise<string[]> {
  return page.evaluate(out => {
    const clicked = [...document.querySelectorAll('body *')].filter(one => getComputedStyle(one).cursor === 'pointer')
    const missed = clicked.filter(one => one.checkVisibility() && one.closest(out) === null)
    const ids = [...document.querySelectorAll('[id]')].map(({ id }) => id)

    return [
      ...missed.map(one => `not reached by the keyboard: ${one.outerHTML.slice(0, 160)}`),
      ...ids.filter((id, i) => ids.indexOf(id) !== i).map(id => `the same id twice: ${id}`),
    ]
  }, `${REACHED}, ${OFF}`)
}

/**
 * What is wrong with a page.
 *
 * @param page the page
 * @returns what is wrong: nothing, if all is well
 */
export async function wrongWith(page: Page): Promise<string[]> {
  const texts = await textsOf(page)
  // (Over a picture it isn't known.)
  const known = texts.filter(({ layers }) => !layers.some(({ image }) => image.includes('url(')))

  return [...await nameless(page), ...known.flatMap(faint), ...await unreached(page)]
}
