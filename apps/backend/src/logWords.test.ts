// What the fields of logs mean.
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { LogWordsSource } from './logWords'

const XML = `<loggermessagefile><logformat name="ATT"><description>Attitude &amp; more</description><fields>
<field name="Roll" units="deg" type="float"><description>how far it leans</description></field>
<field name="Odd" units="" type="float"/></fields></logformat></loggermessagefile>`

it('fetches what fields mean, once', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(new Response(XML)))
  const source = new LogWordsSource({ cacheDir: await mkdtemp(join(tmpdir(), 'words-')), fetch })
  const words = await source.of(2)
  expect(words.ATT).toMatchObject({ about: 'Attitude & more', fields: { Roll: 'how far it leans' } })
  expect(await source.of(2)).toEqual(words)
  expect(fetch.mock.calls.map(call => call[0])).toEqual(['https://autotest.ardupilot.org/LogMessages/Copter/LogMessages.xml'])
})

it('has nothing to say when the server does not answer', async () => {
  const bad = new LogWordsSource({ cacheDir: null, fetch: () => Promise.resolve(new Response('no', { status: 404 })) })
  expect([await bad.of(1), await bad.of(99)]).toEqual([{}, {}])
})
