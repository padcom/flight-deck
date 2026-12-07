// Saving is a download of the text, opening is a file input read with the File API.
import { afterEach, expect, it, vi } from 'vitest'
import { browserFiles } from './files'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

it('saves a text as a download of its name', async () => {
  const blobs: Blob[] = []
  URL.createObjectURL = vi.fn((blob: Blob) => {
    blobs.push(blob)

    return 'blob:test'
  })
  URL.revokeObjectURL = vi.fn()
  const clicked: HTMLAnchorElement[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
    clicked.push(this)
  })
  browserFiles(document).save('parameters.param', 'FENCE_RADIUS,150\n')
  expect(clicked.map(link => [link.download, link.getAttribute('href')])).toEqual([['parameters.param', 'blob:test']])
  await expect(blobs[0]?.text()).resolves.toBe('FENCE_RADIUS,150\n')
  expect(document.querySelector('a')).toBeNull()
})

it('reads the file chosen, and gives null when none was', async () => {
  const inputs: HTMLInputElement[] = []
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function click(this: HTMLInputElement) {
    inputs.push(this)
  })
  const files = browserFiles(document)
  const chosen = files.open('.param')
  const input = inputs[0]!
  expect(input.accept).toBe('.param')
  Object.defineProperty(input, 'files', { value: [new File(['RTL_ALT,1500\n'], 'a.param')] })
  input.dispatchEvent(new Event('change'))
  await expect(chosen).resolves.toBe('RTL_ALT,1500\n')
  const none = files.open('.param')
  inputs[1]!.dispatchEvent(new Event('cancel'))
  await expect(none).resolves.toBeNull()
  expect(document.querySelector('input')).toBeNull()
})

it('saves files in a folder, none over another', async () => {
  const files = new Map([['a.bin', 'old']])
  const entered: string[] = []
  const folder: object = {
    getDirectoryHandle: (name: string) => {
      entered.push(name)

      return Promise.resolve(folder)
    },
    getFileHandle: (name: string, options?: { create: boolean }) => (files.has(name) || options?.create === true
      ? Promise.resolve({
        createWritable: () => Promise.resolve({
          write: (data: Uint8Array) => Promise.resolve(files.set(name, new TextDecoder().decode(data))),
          close: () => Promise.resolve(),
        }),
      })
      : Promise.reject(new DOMException('', 'NotFoundError'))),
  }
  const at = (picker: () => Promise<unknown>) => browserFiles({ defaultView: { showDirectoryPicker: picker } } as never).folder()
  const chosen = await at(() => Promise.resolve(folder))
  await chosen!.save('a.bin', new TextEncoder().encode('new'))
  await chosen!.save('b.bin', new TextEncoder().encode('b'))
  await chosen!.save('/x/../y/c.bin', new TextEncoder().encode('c'))
  expect([...files]).toEqual([['a.bin', 'old'], ['a (2).bin', 'new'], ['b.bin', 'b'], ['c.bin', 'c']])
  expect(entered).toEqual(['x', 'y'])
  expect(await at(() => Promise.reject(new DOMException('', 'AbortError')))).toBeNull()
})
