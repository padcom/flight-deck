import { expect, it } from 'vitest'
import { paramsStateWords } from './paramsState'

it('says how the parameters come while they come: by file transfer in kB, one by one counted, or not known yet', () => {
  expect(paramsStateWords({ kind: 'downloading', received: 0, total: 0, method: null }))
    .toEqual({ key: 'setup.state.downloading', params: {} })
  expect(paramsStateWords({ kind: 'downloading', received: 12_595, total: 41_062, method: 'ftp' }))
    .toEqual({ key: 'setup.state.downloadingFtp', params: { received: '12.3', total: '40.1' } })
  expect(paramsStateWords({ kind: 'downloading', received: 512, total: 1234, method: 'list' }))
    .toEqual({ key: 'setup.state.downloadingList', params: { received: 512, total: 1234 } })
})

it('says how they came once downloaded, and why not by file when they came one by one', () => {
  expect(paramsStateWords({ kind: 'ready', count: 1234, complete: true, source: 'ftp' }))
    .toEqual({ key: 'setup.state.readyFtp', params: { count: 1234 } })
  expect(paramsStateWords({ kind: 'ready', count: 1234, complete: true, source: 'list' }))
    .toEqual({ key: 'setup.state.readyList', params: { count: 1234 } })
  expect(paramsStateWords({ kind: 'ready', count: 1234, complete: true, source: 'list', fallback: 'unsupported' }))
    .toEqual({ key: 'setup.state.readyListBecause', params: { count: 1234, why: 'setup.fallback.unsupported' } })
  expect(paramsStateWords({ kind: 'failed', error: 'x' })).toEqual({ key: 'setup.state.failed', params: { error: 'x' } })
  expect(paramsStateWords({ kind: 'none' })).toEqual({ key: 'setup.state.none', params: {} })
})
