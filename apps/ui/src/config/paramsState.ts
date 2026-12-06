// The line that says how the parameter list is: not downloaded, coming (by file transfer, in kB, or one by one, counted),
// downloaded (how, and why not by file when it came one by one), or failed.
import type { ParamsState } from '@flight-deck/contract'

/** A message: its key and parameters. */
export interface Words {
  /** The message key. */
  key: string
  /** Its parameters. */
  params: Record<string, string | number>
}

/**
 * Bytes in kB, with one decimal.
 *
 * @param bytes the bytes
 * @returns `12.3`
 */
function kilobytes(bytes: number): string {
  return (bytes / 1024).toFixed(1)
}

/**
 * The words of a download under way.
 *
 * @param state the download
 * @returns its words
 */
function downloading(state: Extract<ParamsState, { kind: 'downloading' }>): Words {
  if (state.method === 'ftp') {
    return { key: 'setup.state.downloadingFtp', params: { received: kilobytes(state.received), total: kilobytes(state.total) } }
  }

  return state.method === 'list'
    ? { key: 'setup.state.downloadingList', params: { received: state.received, total: state.total } }
    : { key: 'setup.state.downloading', params: {} }
}

/**
 * The words of a downloaded list.
 *
 * @param state the list
 * @returns its words
 */
function ready(state: Extract<ParamsState, { kind: 'ready' }>): Words {
  if (state.source === 'ftp') {
    return { key: 'setup.state.readyFtp', params: { count: state.count } }
  }

  return state.fallback === undefined
    ? { key: 'setup.state.readyList', params: { count: state.count } }
    : { key: 'setup.state.readyListBecause', params: { count: state.count, why: `setup.fallback.${state.fallback}` } }
}

/** The words of each state. */
const WORDS: { [K in ParamsState['kind']]: (state: Extract<ParamsState, { kind: K }>) => Words } = {
  none: () => ({ key: 'setup.state.none', params: {} }),
  downloading,
  ready,
  failed: state => ({ key: 'setup.state.failed', params: { error: state.error } }),
}

/**
 * How the parameter list is, in words. A `why` parameter is itself a message key, to be put in words first.
 *
 * @param state the list's state
 * @returns the message
 */
export function paramsStateWords(state: ParamsState): Words {
  return (WORDS[state.kind] as (state: ParamsState) => Words)(state)
}
