// ArduPilot's parameter definitions of a released version, `apm.pdef.xml` (what Tools/autotest/param_metadata/xmlemit.py
// writes, and what ArduPilot's server keeps for each version: the server has no JSON of a released version). The file is
// downloaded at run time (by the backend), never bundled: the data set is GPL.
//
//   <paramfile><vehicles><parameters name="ArduCopter">
//     <param humanName="RTL altitude" name="ArduCopter:RTL_ALT" documentation="…" user="Standard">
//       <field name="Range">30 300000</field> <field name="Units">cm</field> <field name="Increment">1</field>
//       <field name="RebootRequired">True</field>
//       <values><value code="0">Disabled</value></values> <bitmask><bit code="0">Roll</bit></bitmask>
//     </param></parameters></vehicles>
//   <libraries><parameters name="SERVO"><param name="SERVO_RATE" …/></parameters></libraries></paramfile>
//
// A vehicle's own parameters are named with the vehicle in front (`ArduCopter:RTL_ALT`), a library's are not. What is kept is
// what the JSON reader keeps (metadata.ts), with the same meaning: the human name is the short description, the documentation the
// long one; when a name is in more than one group the first is kept. The XML is read by xml.ts (no DOM: the package is pure).
import { type Metadata, type ParamMeta, compact, descriptions, flagOf, numberOf, userOf, withGroup } from './paramMeta'
import { type XmlElement, childrenNamed, parseXml } from './xml'

/**
 * The fields of a parameter (`<field name="…">text</field>`), by name.
 *
 * @param param the parameter's element
 * @returns the text of each field
 */
function fieldsOf(param: XmlElement): Map<string, string> {
  return new Map(childrenNamed(param, 'field').map(field => [field.attributes.name ?? '', field.text]))
}

/**
 * Names by code, from the children of one element (`<values><value code="0">…</value></values>`).
 *
 * @param param the parameter's element
 * @param list the element that holds them (`values`, `bitmask`)
 * @returns the names by code, or undefined when there are none
 */
function namesOf(param: XmlElement, list: string): Record<string, string> | undefined {
  const entries = (childrenNamed(param, list)[0]?.children ?? [])
    .map(item => [item.attributes.code ?? '', item.text] as const)
    .filter(([code]) => code !== '')

  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

/**
 * A text attribute that says something.
 *
 * @param param the parameter's element
 * @param name the attribute
 * @returns its value, or undefined when it is missing or empty
 */
function textOf(param: XmlElement, name: string): string | undefined {
  const value = param.attributes[name]

  return value === '' ? undefined : value
}

/**
 * The range field: two numbers with a space between.
 *
 * @param text the field's text, if any
 * @returns the low and the high end, each undefined when it is not a number
 */
function rangeOf(text: string | undefined): { min: number | undefined, max: number | undefined } {
  const [low, high] = (text ?? '').trim().split(/\s+/u)

  return { min: numberOf(low), max: numberOf(high) }
}

/**
 * One parameter.
 *
 * @param param the parameter's element
 * @returns what is known of it
 */
function paramOf(param: XmlElement): ParamMeta {
  const fields = fieldsOf(param)

  return compact({
    ...descriptions(textOf(param, 'humanName'), textOf(param, 'documentation')),
    units: fields.get('Units') || undefined,
    ...rangeOf(fields.get('Range')),
    increment: numberOf(fields.get('Increment')),
    values: namesOf(param, 'values'),
    bits: namesOf(param, 'bitmask'),
    rebootRequired: flagOf(fields.get('RebootRequired')),
    readOnly: flagOf(fields.get('ReadOnly')),
    volatile: flagOf(fields.get('Volatile')),
    user: userOf(param.attributes.user),
  })
}

/**
 * The name of a parameter without the vehicle in front of it (`ArduCopter:RTL_ALT` is `RTL_ALT`).
 *
 * @param name the `name` attribute
 * @returns the parameter's id
 */
function idOf(name: string): string {
  return name.slice(name.indexOf(':') + 1)
}

/**
 * Whether a text is ArduPilot's XML definition file.
 *
 * @param text the text
 * @returns true when it holds a `<paramfile>`
 */
export function isPdefXml(text: string): boolean {
  return text.trimStart().startsWith('<') && text.includes('<paramfile>')
}

/**
 * Keeps a parameter, unless one of its name was kept already (the first group that has a name keeps it).
 *
 * @param out the metadata so far
 * @param param the parameter's element
 * @param group the name of the `<parameters>` that holds it, or null when it is in none
 */
function keep(out: Metadata, param: XmlElement, group: string | null): void {
  const id = idOf(param.attributes.name ?? '')
  if (id !== '' && !out.has(id)) {
    out.set(id, withGroup(paramOf(param), group))
  }
}

/**
 * The group of what is in an element: the name of a `<parameters>`, else the group the element is in.
 *
 * @param element the element
 * @param group the group the element is in, or null
 * @returns the group of its children
 */
function groupIn(element: XmlElement, group: string | null): string | null {
  return element.name === 'parameters' ? element.attributes.name ?? null : group
}

/**
 * Keeps the parameters under an element, in the order of the file.
 *
 * @param out the metadata so far
 * @param element the element
 * @param group the group of the `<parameters>` the element is in, or null
 */
function walk(out: Metadata, element: XmlElement, group: string | null): void {
  for (const child of element.children) {
    if (child.name === 'param') {
      keep(out, child, group)
    } else {
      walk(out, child, groupIn(child, group))
    }
  }
}

/**
 * Reads ArduPilot's XML definition file.
 *
 * @param text the file's text
 * @returns the metadata by parameter name (empty when there is no parameter, or the XML is not well formed)
 */
export function parsePdefXml(text: string): Metadata {
  const root = parseXml(text)
  const out: Metadata = new Map()
  if (root !== null) {
    walk(out, root, null)
  }

  return out
}
