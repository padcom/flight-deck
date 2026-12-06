// The TypeScript the generator writes for an enum and a message, from mavlink-mappings-gen's data model (names, field
// order, offsets and CRC-extra are computed by it; only the output is ours).
import codeUtils from 'mavlink-mappings-gen/dist/generator/code-utils.js'

/** Names mavlink-mappings-gen fixes by hand (their XML names lack an underscore). */
const FIXED_MESSAGE_NAMES = {
  111: 'TimeSync', 138: 'MotionCaptureAttPos', 152: 'MemInfo', 164: 'SimState',
  165: 'HwStatus', 173: 'RangeFinder', 177: 'CompassMotStatus', 253: 'StatusText',
}

/** The wire types that need a bigint. */
const BIG = new Set(['int64_t', 'uint64_t'])

/** The reader of each wire type (in ../bytes). */
const READ = {
  char: 'readU8', int8_t: 'readI8', uint8_t: 'readU8', uint8_t_mavlink_version: 'readU8',
  int16_t: 'readI16', uint16_t: 'readU16', int32_t: 'readI32', uint32_t: 'readU32',
  int64_t: 'readI64', uint64_t: 'readU64', float: 'readF32', double: 'readF64',
}

/** The writer of each wire type that isn't a plain unsigned integer. */
const WRITE = { int64_t: 'writeI64', uint64_t: 'writeU64', float: 'writeF32', double: 'writeF64' }

/**
 * Text as `/** … *\/` doc lines at an indent, wrapped as mavlink-mappings does.
 * @param {string | undefined} text the text
 * @param {string} indent the indent
 * @returns {string[]} the lines
 */
export function doc(text, indent = '') {
  const lines = codeUtils.matchTextToWidth(String(text ?? '').replaceAll(/\s+/gu, ' ').trim()).map(line => line.replaceAll('*/', '*\\/'))
  if (lines.length <= 1) {
    return [`${indent}/** ${lines[0] ?? ''} */`]
  }

  return [`${indent}/**`, ...lines.map(line => `${indent} * ${line}`.trimEnd()), `${indent} */`]
}

const quote = text => JSON.stringify(text)

/**
 * An enum: a class of number constants with `nameOf` (wire data keeps values a dialect doesn't define).
 * @param {object} e mavlink-mappings-gen's enum
 * @returns {string[]} the lines
 */
export function enumCode(e) {
  const lines = ['', ...doc(e.description || e.source.name), `export class ${e.name} {`]
  for (const v of e.values) {
    lines.push(...doc(v.description, '  '), `  static readonly ${v.name} = ${v.value}`)
  }
  const seen = new Map()
  for (const v of e.values) {
    if (!seen.has(String(v.value))) {
      seen.set(String(v.value), `[${v.value}, ${quote(v.name)}]`)
    }
  }
  lines.push(
    '  private static readonly NAMES = new Map<number, string>([',
    `    ${[...seen.values()].join(', ')},`,
    '  ])',
    '',
    `  /** The name of \`value\` (\`${e.values[0]?.name ?? ''}\` …), or null for a value this dialect doesn't define. */`,
    '  static nameOf(value: number): string | null {',
    `    return ${e.name}.NAMES.get(value) ?? null`,
    '  }',
    '}',
  )

  return lines
}

/**
 * The message's fields in wire order with their offsets (as mavlink-mappings-gen lays them out).
 * @param {object[]} fields the fields in the XML's order
 * @returns {object[]} the fields with `offset`, in wire order
 */
export function layout(fields) {
  const sorted = [...fields].sort((a, b) => b.fieldSize - a.fieldSize)
  let offset = 0

  return [...sorted.filter(f => !f.extension), ...fields.filter(f => f.extension)].map((f) => {
    const placed = { ...f, offset }
    offset += f.size

    return placed
  })
}

const isText = f => f.arrayLength && f.source.type.startsWith('char[')
const isSecret = f => f.source.name === 'secret_key'

/**
 * The TypeScript type of a field.
 * @param {object} f the field
 * @returns {string} the type
 */
function fieldType(f) {
  if (isText(f)) {
    return 'string'
  }
  const t = BIG.has(f.itemType) ? 'bigint' : 'number'

  return f.arrayLength ? `${t}[]` : t
}

/**
 * The initial value of a field.
 * @param {object} f the field
 * @returns {string} the value
 */
function initial(f) {
  if (isText(f)) {
    return '\'\''
  }
  if (f.arrayLength) {
    return '[]'
  }

  return BIG.has(f.itemType) ? '0n' : '0'
}

/**
 * The statements that read a field.
 * @param {object} f the placed field
 * @returns {string[]} the lines
 */
function decodeField(f) {
  if (isText(f)) {
    return [`    m.${f.name} = readChars(payload, ${f.offset}, ${f.arrayLength})`]
  }
  if (f.arrayLength) {
    return [
      `    for (let i = 0; i < ${f.arrayLength}; i++) {`,
      `      m.${f.name}.push(${READ[f.itemType]}(payload, ${f.offset} + i * ${f.fieldSize}))`,
      '    }',
    ]
  }

  return [`    m.${f.name} = ${READ[f.itemType]}(payload, ${f.offset})`]
}

/**
 * A statement that writes a value of a field's item type.
 * @param {object} f the field
 * @param {string} at where
 * @param {string} value the value
 * @returns {string} the statement
 */
function write(f, at, value) {
  const writer = WRITE[f.itemType]

  return writer ? `${writer}(into, ${at}, ${value})` : `writeUint(into, ${at}, ${f.fieldSize}, ${value})`
}

/**
 * The statements that write a field.
 * @param {object} f the placed field
 * @returns {string[]} the lines
 */
function encodeField(f) {
  if (isText(f)) {
    return [`    writeChars(into, at + ${f.offset}, ${f.arrayLength}, this.${f.name})`]
  }
  if (f.arrayLength) {
    return [
      `    for (let i = 0; i < ${f.arrayLength} && i < this.${f.name}.length; i++) {`,
      `      ${write(f, `at + ${f.offset} + i * ${f.fieldSize}`, `this.${f.name}[i]!`)}`,
      '    }',
    ]
  }

  return [`    ${write(f, `at + ${f.offset}`, `this.${f.name}`)}`]
}

/**
 * The message's class name.
 * @param {object} m the message
 * @returns {string} its name
 */
export function messageName(m) {
  return FIXED_MESSAGE_NAMES[m.id] ?? m.name
}

/**
 * The static part of a message class: id, name, lengths, CRC-extra and its `MessageInfo`.
 * @param {object} m the message
 * @param {object[]} placed its fields in wire order
 * @returns {string[]} the lines
 */
function staticPart(m, placed) {
  const name = messageName(m)
  const base = m.fields.filter(f => !f.extension).reduce((sum, f) => sum + f.size, 0)

  return [
    `  static readonly MSG_ID = ${m.id}`,
    `  static readonly MSG_NAME = ${quote(m.source.name)}`,
    `  static readonly PAYLOAD_LENGTH = ${m.payloadLength}`,
    `  static readonly MAGIC_NUMBER = ${m.magic}`,
    '  static readonly INFO: MessageInfo = new MessageInfo({',
    `    id: ${m.id}, name: ${quote(m.source.name)}, payloadLength: ${m.payloadLength}, basePayloadLength: ${base}, magic: ${m.magic},`,
    '    fields: [',
    ...placed.map((f) => {
      const props = [
        `source: ${quote(f.source.name)}`, `name: ${quote(f.name)}`, `offset: ${f.offset}`, `extension: ${f.extension}`,
        `size: ${f.fieldSize}`, `type: ${quote(f.fieldType)}`, `units: ${quote(f.units)}`, `length: ${f.arrayLength ?? 0}`,
      ]

      return `      { ${props.join(', ')} },`
    }),
    '    ],',
    `  }, payload => ${name}.decode(payload))`,
  ]
}

/**
 * The fields of a message class, in the XML's order (as mavlink-mappings declares them).
 * @param {object} m the message
 * @returns {string[]} the lines
 */
function fieldsPart(m) {
  return m.fields.flatMap((f) => {
    const notes = [f.source.enum ? `Values: \`${codeUtils.makeClassName(f.source.enum)}\`.` : '', f.units ? `Units: ${f.units}.` : '']
      .filter(Boolean).join(' ')

    return ['', ...doc([f.description, notes].filter(Boolean).join(' '), '  '), `  ${f.name}: ${fieldType(f)} = ${initial(f)}`]
  })
}

/**
 * The string form of a message that carries a secret: the secret is left out (it must never reach a log).
 * @param {object} m the message
 * @returns {string[]} the lines
 */
function redactedPart(m) {
  if (!m.fields.some(isSecret)) {
    return []
  }
  const shown = m.fields.map(f => (isSecret(f) ? `${f.name} = redacted` : `${f.name} = \${String(this.${f.name})}`))

  return [
    '',
    '  /** The message with its secret left out (it must never reach a log). */',
    '  override toString(): string {',
    `    return \`${messageName(m)} (${shown.join(', ')})\``,
    '  }',
    '',
    '  /**',
    '   * What Node\'s `inspect` (and so `console.log`) shows: the same, with the secret left out.',
    '   *',
    '   * @returns the text',
    '   */',
    '  [Symbol.for(\'nodejs.util.inspect.custom\')](): string {',
    '    return this.toString()',
    '  }',
  ]
}

/**
 * The message with mavlink-mappings-gen's leading underscore taken off its field names (`_param1` is `param1`), where
 * that clashes with no other field: the lint rules refuse dangling underscores.
 * @param {object} m the message
 * @returns {object} the message with plain field names
 */
function withPlainNames(m) {
  const names = new Set(m.fields.map(f => f.name))
  const plain = f => (f.name.startsWith('_') && !names.has(f.name.slice(1)) ? { ...f, name: f.name.slice(1) } : f)

  return { ...m, fields: m.fields.map(plain) }
}

/**
 * A message class.
 * @param {object} message mavlink-mappings-gen's message
 * @returns {string[]} the lines
 */
export function messageCode(message) {
  const m = withPlainNames(message)
  const name = messageName(m)
  const placed = layout(m.fields)
  const deprecated = m.deprecated
    ? [`Deprecated since ${m.deprecated.since ?? 'unknown'}, replaced by ${m.deprecated.replacedBy ?? 'unknown'}.`]
    : []

  return [
    '',
    ...doc([m.description || m.source.name, ...deprecated].join(' ')),
    `export class ${name} extends MavLinkData {`,
    ...staticPart(m, placed),
    ...fieldsPart(m),
    '',
    `  /** A ${m.source.name} from \`payload\` (zeros past its end). */`,
    `  static decode(payload: Uint8Array): ${name} {`,
    `    const m = new ${name}()`,
    ...placed.flatMap(decodeField),
    '    return m',
    '  }',
    '',
    '  override encode(into: Uint8Array, at: number): void {',
    ...placed.flatMap(encodeField),
    '  }',
    '',
    '  override info(): MessageInfo {',
    `    return ${name}.INFO`,
    '  }',
    ...redactedPart(m),
    '}',
  ]
}
