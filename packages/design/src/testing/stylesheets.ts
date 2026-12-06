// The kit's stylesheets as text, for the tests that read them (Drone Configurator read them from the disk; here Vite gives them
// as strings, so the tests need no Node APIs).

const STYLES = import.meta.glob<string>('../styles/*.css', { query: '?raw', import: 'default', eager: true })
const TOKENS = import.meta.glob<string>('../tokens/tokens.css', { query: '?raw', import: 'default', eager: true })

/** The names of the generic stylesheets (styles/), without the tokens and the font faces. */
export const STYLESHEETS = Object.keys(STYLES).map(path => path.replace('../styles/', '')).sort()

/**
 * A stylesheet of the kit, as written.
 *
 * @param name its file name: `tokens.css` or one in styles/
 * @returns its text, or an empty string when there is no such file
 */
export function readRaw(name: string): string {
  return (name === 'tokens.css' ? TOKENS['../tokens/tokens.css'] : STYLES[`../styles/${name}`]) ?? ''
}

/**
 * A stylesheet of the kit, without its comments.
 *
 * @param name its file name: `tokens.css` or one in styles/
 * @returns its text
 */
export function read(name: string): string {
  return readRaw(name).replaceAll(/\/\*[^]*?\*\//gu, '')
}
