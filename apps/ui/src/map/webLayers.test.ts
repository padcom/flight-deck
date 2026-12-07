// Layers of the web.
import { expect, it } from 'vitest'
import { webShapes } from './webLayers'

const LINE = '<kml><Placemark><LineString><coordinates>21,52,0 22,53,0</coordinates></LineString></Placemark></kml>'

it('reads a file, and those it names', async () => {
  const files: Record<string, string> = {
    'https://a/x.kml': '<kml><NetworkLink><Link><href>https://a/y.kml?a=1&amp;b=2</href></Link></NetworkLink></kml>',
    'https://a/y.kml?a=1&b=2': LINE,
  }
  const fetched = (url: string): Promise<Uint8Array | null> => (
    Promise.resolve(files[url] === undefined ? null : new TextEncoder().encode(files[url])))
  const [shape] = await webShapes(fetched, 'https://a/x.kml')
  expect(shape?.points).toHaveLength(2)
  expect(await webShapes(fetched, 'https://a/none.kml')).toEqual([])
})
