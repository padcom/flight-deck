// A reader for .resx files: the `<data>` entries, with their values decoded. Only the neutral (English) file is read;
// the caller never passes `X.<culture>.resx`. Binary entries (images, with a mimetype) are skipped.
import type { Value } from './values.ts'

/** A resource entry. */
export interface ResxEntry {
  /** Its text. */
  readonly value: string
  /** Its .NET type (`System.Drawing.Size, System.Drawing`), or null for a string. */
  readonly type: string | null
}

/** Where a control is in a TableLayoutPanel. */
export interface Cell {
  /** Its column. */
  readonly col: number
  /** Its row. */
  readonly row: number
  /** How many columns it spans. */
  readonly colSpan: number
  /** How many rows it spans. */
  readonly rowSpan: number
}

const ENTITIES: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: '\'' }
const REFERENCE = /<!\[CDATA\[(?<cdata>[\s\S]*?)\]\]>|&#x(?<hex>[\da-f]+);|&#(?<decimal>\d+);|&(?<entity>[a-z]+);/giu
const PARSERS: Readonly<Record<string, (text: string) => Value>> = {
  'System.Boolean': text => text.toLowerCase() === 'true',
  'System.Drawing.Point': text => text.split(',').map(Number),
  'System.Drawing.Size': text => text.split(',').map(Number),
  ...Object.fromEntries(['Byte', 'Int16', 'Int32', 'Int64', 'UInt16', 'UInt32', 'UInt64', 'Decimal', 'Double', 'Single']
    .map(type => [`System.${type}`, Number])),
}

/** The named groups of a character reference, an entity or a CDATA section. */
interface Reference {
  readonly cdata?: string
  readonly hex?: string
  readonly decimal?: string
  readonly entity?: string
}

/**
 * The code point of a character reference.
 *
 * @param groups the reference's named groups
 * @returns the code point, NaN when it isn't a character reference
 */
function codePoint(groups: Reference): number {
  return groups.hex === undefined ? Number(groups.decimal) : Number.parseInt(groups.hex, 16)
}

/**
 * The text a character reference, an entity or a CDATA section stands for.
 *
 * @param whole the whole match
 * @param groups its named groups
 * @returns the text
 */
function referenced(whole: string, groups: Reference): string {
  if (groups.cdata !== undefined) {
    return groups.cdata
  }
  const code = codePoint(groups)

  return Number.isNaN(code) ? ENTITIES[String(groups.entity)] ?? whole : String.fromCodePoint(code)
}

/**
 * Decodes XML character references and entities, and CDATA sections.
 *
 * @param text the XML text
 * @returns the text
 */
export function decodeXml(text: string): string {
  return text.replaceAll(REFERENCE, (...args: unknown[]) => referenced(String(args[0]), args.at(-1) as Reference))
}

/**
 * Reads the attributes of an XML start tag.
 *
 * @param text the text between the tag's name and its end
 * @returns the attributes, decoded
 */
export function attributes(text: string): Map<string, string> {
  return new Map([...text.matchAll(/(?<name>[\w:.-]+)\s*=\s*(?:"(?<double>[^"]*)"|'(?<single>[^']*)')/gu)]
    .map(({ groups = {} }) => [String(groups.name), decodeXml(groups.double ?? String(groups.single))]))
}

/**
 * The text inside a `<value>` element.
 *
 * @param body the `<data>` element's body
 * @returns the text, empty when there is none
 */
function innerValue(body: string): string {
  return /<value>(?<value>[\s\S]*?)<\/value>/u.exec(body)?.groups?.value ?? ''
}

/**
 * The value of a `<data>` element's body: `<value>...</value>`, or empty for `<value />` or none.
 *
 * @param body the element's body
 * @param preserve whether its whitespace is kept (`xml:space="preserve"`); otherwise the value is trimmed
 * @returns the value
 */
function valueOf(body: string, preserve: boolean): string {
  const value = decodeXml(innerValue(body))

  return preserve ? value : value.trim()
}

/**
 * Reads one `<data>` element.
 *
 * @param attributeText its attributes
 * @param body its body
 * @returns its name and entry, or null for a binary entry (one with a mimetype) or one without a name
 */
function dataEntry(attributeText: string, body: string): [string, ResxEntry] | null {
  const attrs = attributes(attributeText)
  const name = attrs.get('name')
  if (name === undefined || attrs.has('mimetype')) {
    return null
  }

  return [name, { value: valueOf(body, attrs.get('xml:space') === 'preserve'), type: attrs.get('type') ?? null }]
}

/**
 * Reads the `<data>` entries of a .resx file.
 *
 * @param xml the file's text
 * @returns the entries, by name
 */
export function readResx(xml: string): Map<string, ResxEntry> {
  const withoutComments = xml.replaceAll(/<!--[\s\S]*?-->/gu, '')
  const elements = [...withoutComments.matchAll(/<data\b(?<attributes>[^>]*?)(?:\/>|>(?<body>[\s\S]*?)<\/data>)/gu)]

  return new Map(elements.map(({ groups = {} }) => dataEntry(String(groups.attributes), groups.body ?? ''))
    .filter(entry => entry !== null))
}

/**
 * The value of an entry, typed: booleans, numbers, and points and sizes as `[x, y]`; text otherwise.
 *
 * @param entry the entry
 * @returns the value
 */
export function entryValue(entry: ResxEntry): Value {
  const parse = PARSERS[String(entry.type).split(',')[0] ?? '']

  return parse === undefined ? entry.value : parse(entry.value)
}

/**
 * Reads the cells of a TableLayoutPanel's `LayoutSettings` (XML inside a resource).
 *
 * @param xml the settings
 * @returns each control's cell, by name
 */
export function layoutCells(xml: string): Map<string, Cell> {
  return new Map([...xml.matchAll(/<Control\b(?<attributes>[^>]*?)\/?>/gu)].map(({ groups = {} }) => {
    const attrs = attributes(String(groups.attributes))
    const number = (name: string, fallback: string): number => Number(attrs.get(name) ?? fallback)
    const cell = {
      col: number('Column', '0'), row: number('Row', '0'), colSpan: number('ColumnSpan', '1'), rowSpan: number('RowSpan', '1'),
    }

    return [String(attrs.get('Name')), cell]
  }))
}
