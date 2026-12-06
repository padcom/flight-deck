import { expect, it } from 'vitest'
import { childrenNamed, parseXml } from './xml'

it('reads elements, their attributes and their own text, skipping the declaration, comments and a DOCTYPE', () => {
  const root = parseXml('<?xml version="1.0"?>\n<!DOCTYPE a>\n<!-- x --><a k="it\'s" j=\'"two"\'><b>hi</b><b/>tail</a>\n')

  expect(root?.name).toBe('a')
  expect(root?.attributes).toEqual({ k: 'it\'s', j: '"two"' })
  expect(root?.text).toBe('tail')
  expect(childrenNamed(root!, 'b').map(b => b.text)).toEqual(['hi', ''])
})

it('reads the entities XML defines and character references, and keeps CDATA as it is', () => {
  const root = parseXml('<a t="&lt;&gt;&amp;&quot;&apos;&#65;&#x42;&#10;x">&amp;<![CDATA[&lt;]]></a>')

  expect(root?.attributes.t).toBe('<>&"\'AB\nx')
  expect(root?.text).toBe('&&lt;')
})

it('makes whitespace in an attribute a space, as XML does', () => {
  expect(parseXml('<a t="one\ntwo\tthree"/>')?.attributes.t).toBe('one two three')
})

it.each([
  ['an unclosed element', '<a><b></a>'],
  ['an element closed by another', '<a></b>'],
  ['a cut file', '<a><b>'],
  ['two roots', '<a/><b/>'],
  ['text outside the root', '<a/>text'],
  ['a bare ampersand', '<a>&</a>'],
  ['an unknown entity', '<a>&nbsp;</a>'],
  ['a reference to no character', '<a>&#0;</a>'],
  ['a broken tag', '<a <b/></a>'],
  ['nothing', ''],
])('refuses %s', (_what, text) => {
  expect(parseXml(text)).toBeNull()
})
