// The Full Parameter List in the app, over an in-memory backend whose vehicle has about a thousand parameters (an ArduCopter has
// some 1300): only the rows in view are drawn, the search filters, a value edited is a draft that Write writes and the vehicle
// reads back, the keys reach the panes, a file loaded opens its review, the favourites are kept. And the time a keystroke in the
// search takes over 1300 parameters (docs/ELECTRON-UI.md, "Performance budgets": the parameter filter keystroke).
import type { ParamEntry } from '@flight-deck/contract'
import { flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { flying, setup } from '../testing/workspace'

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

/** The groups of the made-up vehicle's parameters (ArduPilot's prefixes). */
const PREFIXES = ['ATC', 'BATT', 'COMPASS', 'EK3', 'INS', 'MOT', 'PSC', 'RC', 'SERVO', 'WPNAV', 'LOG', 'GPS', 'SR0', 'SCHED']

/**
 * A vehicle's parameters: the fence's five, and made-up ones in ArduPilot's groups to make up the count.
 *
 * @param count how many
 * @returns the parameters
 */
function vehicleParams(count: number): ParamEntry[] {
  const fence = ['FENCE_ACTION', 'FENCE_ALT_MAX', 'FENCE_ENABLE', 'FENCE_RADIUS', 'FENCE_TYPE']
    .map(name => ({ name, value: name === 'FENCE_RADIUS' ? 150 : 1, type: name === 'FENCE_RADIUS' ? 9 : 2 }))
  const others = Array.from({ length: count - fence.length }, (_, i) => ({
    name: `${PREFIXES[i % PREFIXES.length]}_P${Math.floor(i / PREFIXES.length)}`, value: i % 7, type: 9,
  }))

  return [...fence, ...others]
}

/**
 * ArduPilot's definitions of the parameters (apm.pdef.xml): a name and a sentence each, and a range for the fence radius.
 *
 * @param list the parameters
 * @returns the text
 */
function definitions(list: readonly ParamEntry[]): string {
  const one = (p: ParamEntry) => `<param humanName="${p.name.replaceAll('_', ' ').toLowerCase()}" name="ArduCopter:${p.name}" `
    + `documentation="What ${p.name} sets, in a sentence of some length as ArduPilot writes them."><field name="Range">0 10000`
    + '</field></param>'

  return `<?xml version="1.0"?>\n<paramfile><vehicles><parameters name="ArduCopter">${list.map(one).join('\n')}`
    + '</parameters></vehicles><libraries></libraries></paramfile>\n'
}

/**
 * The app connected to a vehicle with the parameters, downloaded, on the Full Parameter List.
 *
 * @param count how many parameters the vehicle has
 * @returns the page and what the backend was asked
 */
async function onFullList(count: number) {
  const list = vehicleParams(count)
  const backend: { emit?: (entries: ParamEntry[]) => void } = {}
  const { wrapper, server, asked } = setup({
    'params.download': () => {
      backend.emit?.(list)

      return { kind: 'ready', count: list.length, complete: true, source: 'ftp' }
    },
    'params.metadata': () => ({ kind: 'ready', source: 'versioned', version: '4.6.0', text: definitions(list), format: 'xml' }),
    'params.set': ({ name, value }) => {
      asked.push({ method: 'params.set', params: { name, value } })

      return { ok: true, value }
    },
  })
  backend.emit = entries => server.emit('params.changed', entries)
  await flushPromises()
  server.emit('link.state', { kind: 'connected', target: { kind: 'sim' }, system: 1 })
  server.emit('vehicle.state', flying())
  await wrapper.find('[data-command-button="nav.config"]').trigger('click')
  await flushPromises()
  await wrapper.find('[data-command-button="params.download"]').trigger('click')
  await flushPromises()
  await wrapper.find('[data-nav-item="config.full-parameter-list"]').trigger('click')
  await flushPromises()

  return { wrapper, asked }
}

/**
 * The names of the rows drawn.
 *
 * @param wrapper the page
 * @param wrapper.findAll finds elements
 * @returns the names
 */
function rows(wrapper: { findAll(selector: string): { attributes(name: string): string | undefined }[] }): string[] {
  return wrapper.findAll('.param-list tbody tr[data-id]').map(row => row.attributes('data-id') ?? '')
}

it('lists a thousand parameters drawing only the rows in view, and the search filters them', async () => {
  const { wrapper } = await onFullList(1000)
  const page = wrapper.find('[data-page="config.full-parameter-list"]')
  expect(page.find('[data-screen="ConfigRawParams"]').exists()).toBe(true)
  expect(rows(wrapper).length).toBeGreaterThan(0)
  expect(rows(wrapper).length).toBeLessThan(100)
  expect(page.find('.list-status').text()).toContain('1000')
  expect(page.find('.param-list.described').exists()).toBe(true)
  await page.find('.param-search-input').setValue('FENCE')
  expect(rows(wrapper)).toEqual(['FENCE_ACTION', 'FENCE_ALT_MAX', 'FENCE_ENABLE', 'FENCE_RADIUS', 'FENCE_TYPE'])
})

it('edits a parameter: a draft, in the changes to write, written by Write and read back verified', async () => {
  const { wrapper, asked } = await onFullList(1000)
  await wrapper.find('.param-search-input').setValue('FENCE_RADIUS')
  await wrapper.find('tr[data-id="FENCE_RADIUS"]').trigger('click')
  const field = () => wrapper.find('.detail [data-param="FENCE_RADIUS"]')
  expect(field().find('input').element.value).toBe('150')
  await field().find('input').setValue('175')
  await field().find('input').trigger('blur')
  expect(field().attributes('data-status')).toBe('draft')
  expect(wrapper.find('.staged-row[data-id="FENCE_RADIUS"]').exists()).toBe(true)
  await wrapper.find('.write-staged').trigger('click')
  await flushPromises()
  expect(asked.filter(a => a.method === 'params.set'))
    .toEqual([{ method: 'params.set', params: { name: 'FENCE_RADIUS', value: 175 } }])
  expect(field().attributes('data-status')).toBe('verified')
  expect(wrapper.find('tr[data-id="FENCE_RADIUS"] .num').text()).toBe('175')
})

it('writes what is typed with Ctrl+Enter, and goes to the search with Ctrl+/ and between panes with F6', async () => {
  const { wrapper, asked } = await onFullList(200)
  await wrapper.find('.param-search-input').setValue('FENCE_RADIUS')
  await wrapper.find('tr[data-id="FENCE_RADIUS"]').trigger('click')
  const input = wrapper.find<HTMLInputElement>('.detail [data-param="FENCE_RADIUS"] input')
  input.element.focus()
  await input.setValue('180')
  input.element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
  await flushPromises()
  expect(asked.filter(a => a.method === 'params.set'))
    .toEqual([{ method: 'params.set', params: { name: 'FENCE_RADIUS', value: 180 } }])
  window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', ctrlKey: true }))
  await flushPromises()
  expect(document.activeElement?.classList.contains('param-search-input')).toBe(true)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F6' }))
  await flushPromises()
  expect(document.activeElement?.classList.contains('param-list')).toBe(true)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F6', shiftKey: true }))
  await flushPromises()
  expect(document.activeElement?.classList.contains('param-search-input')).toBe(true)
})

it('loads a file chosen, reviews it, and makes drafts of the changes ticked', async () => {
  const { wrapper } = await onFullList(200)
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function choose(this: HTMLInputElement) {
    if (this.type === 'file') {
      Object.defineProperty(this, 'files', { value: [new File(['FENCE_RADIUS,250\n'], 'fence.param')] })
      this.dispatchEvent(new Event('change'))
    }
  })
  await wrapper.find('.param-files .trigger').trigger('click')
  await wrapper.find('.param-files .load-file').trigger('click')
  await flushPromises()
  const review = wrapper.find('.params > .review')
  expect(review.find('tr[data-id="FENCE_RADIUS"]').text()).toContain('250')
  await review.find('tr[data-id="FENCE_RADIUS"] input[type="checkbox"]').setValue(true)
  await review.find('.apply').trigger('click')
  await flushPromises()
  expect(wrapper.find('.staged-row[data-id="FENCE_RADIUS"]').text()).toContain('250')
})

it('keeps a starred parameter for the next window', async () => {
  const { wrapper } = await onFullList(200)
  await wrapper.find('.param-search-input').setValue('FENCE_RADIUS')
  await wrapper.find('tr[data-id="FENCE_RADIUS"] .star button').trigger('click')
  await flushPromises()
  expect(JSON.parse(localStorage.getItem('flight-deck:params.favourites') ?? '[]')).toEqual(['FENCE_RADIUS'])
})

it('filters 1300 parameters in a keystroke within the budget', async () => {
  const { wrapper } = await onFullList(1300)
  expect(wrapper.find('.param-list.described').exists()).toBe(true)
  const search = wrapper.find('.param-search-input')
  const times: number[] = []
  await ['F', 'FE', 'FEN', 'FENC', 'FENCE'].reduce(async (before, query) => {
    await before
    const start = performance.now()
    await search.setValue(query)
    times.push(performance.now() - start)
  }, Promise.resolve())
  const worst = Math.max(...times)
  console.info(`Parameter filter keystroke over 1300 parameters: ${times.map(ms => ms.toFixed(1)).join(', ')} ms`)
  expect(rows(wrapper)).toHaveLength(5)
  expect(worst).toBeLessThan(100)
})
