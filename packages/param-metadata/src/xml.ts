// A small XML reader for ArduPilot's definition file (apm.pdef.xml), from plain text: no DOM, no dependency, so the package runs
// anywhere (the backend, a worker, the renderer, a browser build). It reads well-formed XML into elements with their attributes,
// their child elements and their own text; it skips the XML declaration, processing instructions, comments and a DOCTYPE (an
// internal subset's entities are not defined: a reference to one is refused). Anything that is not well formed (a tag that is
// not closed or closed by another, a second root, text outside the root, a bare `&` or an unknown entity) gives null, as
// Drone Configurator's DOMParser gave a `parsererror`. Namespaces are names like any other (`xsi:noNamespaceSchemaLocation`).

/** An element: its name, its attributes, its child elements in order, and its own text (not its children's). */
export interface XmlElement {
  /** The tag's name. */
  name: string
  /** The attributes, with their whitespace made spaces and then the references read (as XML says: `&#10;` stays a newline). */
  attributes: Readonly<Record<string, string>>
  /** The child elements, in order. */
  children: XmlElement[]
  /** The element's own text: its text and CDATA, joined (the text of its child elements is theirs). */
  text: string
}

/** One token: a comment, a processing instruction, CDATA, a DOCTYPE, a closing tag, an opening tag, or text. */
const TOKEN = new RegExp([
  String.raw`<!--[\s\S]*?-->`,
  String.raw`<\?[\s\S]*?\?>`,
  String.raw`<!\[CDATA\[(?<cdata>[\s\S]*?)\]\]>`,
  String.raw`<!DOCTYPE(?:[^>[]|\[[^\]]*\])*>`,
  String.raw`<\/(?<close>[^\s<>/]+)\s*>`,
  String.raw`<(?<open>[^\s<>/!?]+)(?<attrs>(?:\s+[^\s<>/=]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(?<empty>\/?)>`,
  String.raw`(?<text>[^<]+)`,
].join('|'), 'uy')

/** One attribute of an opening tag. */
const ATTRIBUTE = /(?<name>[^\s=]+)\s*=\s*(?:"(?<double>[^"]*)"|'(?<single>[^']*)')/gu

/** A reference: a named entity, a decimal or a hexadecimal character. */
const REFERENCE = /&(?<ref>[a-z]+|#\d+|#x[\da-f]+);/giu

/** The five entities XML defines. */
const ENTITIES: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: '\'' }

/** The highest code point there is. */
const MAX_CODE_POINT = 0x10_FF_FF

/** Something is not well formed: thrown inside the reader, and turned into null by `parseXml`. */
class Malformed extends Error {}

/**
 * Stops the reading: the text is not well formed.
 *
 * @throws {Malformed} always
 */
function fail(): never {
  throw new Malformed()
}

/**
 * The number of a character reference.
 *
 * @param ref the reference without its `&` and `;` (`#65`, `#x41`)
 * @returns the code point
 */
const codeOf = (ref: string): number => Number(ref.replace(/^#x/u, '0x').replace(/^#/u, ''))

/**
 * The character a reference stands for.
 *
 * @param ref the reference without its `&` and `;`: a name, or `#` and a number in decimal or (after `x`) in hexadecimal
 * @returns the text, or undefined for a name XML does not define or a number that is no character
 */
function characterOf(ref: string): string | undefined {
  if (!ref.startsWith('#')) {
    return ENTITIES[ref]
  }
  const code = codeOf(ref)

  return code > 0 && code <= MAX_CODE_POINT ? String.fromCodePoint(code) : undefined
}

/**
 * Text with its references read.
 *
 * @param raw the text as it is written
 * @returns the text it stands for
 * @throws {Malformed} for a `&` that starts no reference, or a reference to nothing
 */
function decoded(raw: string): string {
  const text = raw.replaceAll(REFERENCE, (_all, ref: string) => characterOf(ref) ?? fail())

  return raw.replaceAll(REFERENCE, '').includes('&') ? fail() : text
}

/**
 * The attributes of an opening tag: whitespace in a value is a space (XML's normalisation of attribute values), and a character
 * reference is read after that (a `&#10;` is a newline).
 *
 * @param raw what the tag has after its name
 * @returns the attributes by name
 */
function attributesOf(raw: string): Record<string, string> {
  const attributes: Record<string, string> = {}
  for (const match of raw.matchAll(ATTRIBUTE)) {
    const { name, double, single } = match.groups as { name: string, double?: string, single?: string }
    attributes[name] = decoded((double ?? single ?? '').replaceAll(/[\t\n\r]/gu, ' '))
  }

  return attributes
}

/** Where the reader is: the root, and the elements that are open. */
class Reader {
  /** The document's element, once it is opened. */
  root: XmlElement | null = null

  /** The elements that are open, innermost last. */
  readonly open: XmlElement[] = []

  /**
   * An opening tag.
   *
   * @param name the element's name
   * @param attrs what the tag has after its name
   * @param empty whether it closes itself (`<a/>`)
   */
  opened(name: string, attrs: string, empty: boolean): void {
    const element: XmlElement = { name, attributes: attributesOf(attrs), children: [], text: '' }
    this.place(element)

    if (!empty) {
      this.open.push(element)
    }
  }

  /**
   * Puts a new element in the open one, or makes it the root when none is open.
   *
   * @param element the element
   * @throws {Malformed} for a second root
   */
  place(element: XmlElement): void {
    const parent = this.open.at(-1)
    if (parent !== undefined) {
      parent.children.push(element)
    } else {
      this.root = this.root === null ? element : fail()
    }
  }

  /**
   * A closing tag: it closes the element opened last.
   *
   * @param name the element's name
   * @throws {Malformed} when that element has another name, or none is open
   */
  closed(name: string): void {
    if (this.open.pop()?.name !== name) {
      fail()
    }
  }

  /**
   * Text: the open element's (outside the root only whitespace may be).
   *
   * @param text the text it stands for
   * @throws {Malformed} for text outside the root
   */
  texted(text: string): void {
    const parent = this.open.at(-1)
    if (parent !== undefined) {
      parent.text += text
    } else if (text.trim() !== '') {
      fail()
    }
  }

  /**
   * The root, once the text is read.
   *
   * @returns it
   * @throws {Malformed} when an element is still open, or there is no root
   */
  done(): XmlElement {
    return this.open.length === 0 && this.root !== null ? this.root : fail()
  }
}

/** What a token has: the groups of TOKEN. */
type Groups = Partial<Record<'cdata' | 'close' | 'open' | 'attrs' | 'empty' | 'text', string>>

/**
 * The text of a text or CDATA token (a comment, an instruction or a DOCTYPE has none).
 *
 * @param groups what the token has
 * @returns the text it stands for
 */
const textOf = (groups: Groups): string => groups.cdata ?? decoded(groups.text ?? '')

/**
 * Reads one token.
 *
 * @param reader where the reader is
 * @param groups what the token has
 */
function token(reader: Reader, groups: Groups): void {
  if (groups.open !== undefined) {
    reader.opened(groups.open, groups.attrs ?? '', groups.empty === '/')
  } else if (groups.close !== undefined) {
    reader.closed(groups.close)
  } else {
    reader.texted(textOf(groups))
  }
}

/**
 * Reads the tokens of a text, from its start to its end.
 *
 * @param text the text
 * @returns the document's element
 * @throws {Malformed} when the text is not well formed
 */
function read(text: string): XmlElement {
  const reader = new Reader()
  const tokens = new RegExp(TOKEN)
  while (tokens.lastIndex < text.length) {
    const groups = tokens.exec(text)?.groups ?? fail()
    token(reader, groups)
  }

  return reader.done()
}

/**
 * Reads an XML document.
 *
 * @param text the document's text
 * @returns its element, or null when the text is not well-formed XML
 */
export function parseXml(text: string): XmlElement | null {
  try {
    return read(text)
  } catch (error) {
    if (error instanceof Malformed) {
      return null
    }
    throw error
  }
}

/**
 * The child elements of an element that have a name.
 *
 * @param element the element
 * @param name the children's name
 * @returns them, in order
 */
export function childrenNamed(element: XmlElement, name: string): XmlElement[] {
  return element.children.filter(child => child.name === name)
}
