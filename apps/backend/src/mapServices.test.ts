import { expect, it, vi } from 'vitest'
import { MapServices, layersOf } from './mapServices'

const WMS = `<WMT_MS_Capabilities><Layer><Title>All</Title>
  <Layer queryable="1"><Name>ortho</Name><Title>Orthophoto &amp; more</Title></Layer></Layer></WMT_MS_Capabilities>`
const set = (id: string, crs: string): string => `<TileMatrixSet><ows:Identifier>${id}</ows:Identifier>
  <ows:SupportedCRS>${crs}</ows:SupportedCRS><TileMatrix><ows:Identifier>W:0</ows:Identifier>
  <ScaleDenominator>559082264.0287178</ScaleDenominator></TileMatrix></TileMatrixSet>`
const layer = (resource: string): string => `<Layer><ows:Title>Map</ows:Title>
  <Style isDefault="true"><ows:Identifier>plain</ows:Identifier></Style>
  <ows:Identifier>base</ows:Identifier><Format>image/png</Format>
  <TileMatrixSetLink><TileMatrixSet>web</TileMatrixSet></TileMatrixSetLink>${resource}</Layer>`
const wmts = (resource = ''): string => `<Capabilities><Contents>${layer(resource)}
  ${set('odd', 'urn:ogc:def:crs:EPSG::2180')}${set('web', 'urn:ogc:def:crs:EPSG::3857')}</Contents></Capabilities>`

it('knows the maps of a WMS and of a WMTS', () => {
  const [wms, ...more] = layersOf(WMS, 'https://a.b/wms?x=1')
  expect(more).toEqual([])
  expect(wms).toMatchObject({ name: 'Orthophoto & more' })
  expect(wms!.template).toMatch(/^https:\/\/a\.b\/wms\?SERVICE=WMS.*LAYERS=ortho&BBOX=\{bbox\}$/u)
  expect(layersOf(wmts(), 'https://a.b/wmts')[0]).toMatchObject({
    name: 'Map',
    template: expect.stringContaining('LAYER=base&STYLE=plain&TILEMATRIXSET=web&TILEMATRIX=W:{z}&TILEROW={y}&TILECOL={x}'),
  })
  const resource = '<ResourceURL template="https://t/{Style}/{TileMatrixSet}/{TileMatrix}/{TileCol}/{TileRow}.png"/>'
  expect(layersOf(wmts(resource), '')[0]!.template).toBe('https://t/plain/web/W:{z}/{x}/{y}.png')
  expect(layersOf(wmts().replaceAll('3857', '9999'), '')).toEqual([])
})

it('asks the servers, and takes silence for nothing', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
  const services = new MapServices({ userAgent: 'x', fetch })
  fetch.mockResolvedValueOnce(Response.json([{ display_name: 'Here', lat: '1.5', lon: '2' }]))
  expect(await services.find('a b')).toEqual([{ name: 'Here', lat: 1.5, lon: 2 }])
  expect(String(fetch.mock.calls[0]![0])).toContain('q=a+b')
  fetch.mockResolvedValueOnce(new Response(WMS))
  expect(await services.layers('https://a.b/wms')).toHaveLength(1)
  expect(String(fetch.mock.calls[1]![0])).toBe('https://a.b/wms?SERVICE=WMS&REQUEST=GetCapabilities')
  fetch.mockRejectedValue(new Error('no'))
  const silent = [services.find('x'), services.layers('https://a.b/c.xml'), services.layers('file:///x')]
  expect(await Promise.all<unknown>(silent)).toEqual([[], [], []])
})
