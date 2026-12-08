// The rehearsal of a mission as the UI has it: how it goes, where the simulated vehicle was, and what that says.
import type { ControlOutcome, RehearsalSetup, RehearsalState } from '@flight-deck/contract'
import type { Position } from '@flight-deck/mission'
import { type ShallowRef, shallowRef } from 'vue'
import { type Finding, type RehearsalBasis, type RehearsalRun, findingsOf } from '../plan/rehearsal'
import type { ToolClient } from './toolStores'

/** The stages in which it is over. */
const OVER: ReadonlySet<RehearsalState['stage']> = new Set(['done', 'stopped', 'failed'])

/** A rehearsal. */
export interface RehearsalStore {
  /** The rehearsal, or null while none is shown. */
  now: ShallowRef<RehearsalRun | null>
  /** What it says once it is over, or null. */
  findings: ShallowRef<readonly Finding[] | null>
  /** Whether one is under way. */
  running(): boolean
  /** Begins one. */
  start(setup: RehearsalSetup, basis: RehearsalBasis): Promise<ControlOutcome>
  /** Ends it. */
  stop(): Promise<ControlOutcome>
  /** Shows it no more. */
  hide(): void
}

/**
 * What is asked for.
 *
 * @param client the client
 * @param now the rehearsal
 * @param findings what it says
 * @returns the requests
 */
function requestsOf(
  client: ToolClient, now: RehearsalStore['now'], findings: RehearsalStore['findings'],
): Pick<RehearsalStore, 'start' | 'stop' | 'hide'> {
  return {
    start: async (setup, basis) => {
      findings.value = null
      now.value = { stage: 'starting', points: [], said: [], basis }
      const outcome = await client.request('rehearsal.start', setup)
      now.value = outcome.ok ? now.value : null

      return outcome
    },
    stop: () => client.request('rehearsal.stop'),
    hide: () => {
      now.value = null
    },
  }
}

/**
 * The rehearsal over a backend client.
 *
 * @param client the client
 * @param heights how high the ground is at places
 * @param offs takes what stops following it
 * @returns the store
 */
export function createRehearsalStore(
  client: ToolClient, heights: (places: readonly Position[]) => Promise<(number | null)[]>, offs: (() => void)[],
): RehearsalStore {
  const now = shallowRef<RehearsalRun | null>(null)
  const findings = shallowRef<readonly Finding[] | null>(null)
  const running = (): boolean => now.value !== null && !OVER.has(now.value.stage)
  const judge = async (run: RehearsalRun): Promise<void> => {
    const [home = null, ...places] = await heights([run.basis.home, ...run.points])
    findings.value = now.value === run ? findingsOf(run, { home, places }) : findings.value
  }
  offs.push(client.on('rehearsal.state', state => {
    if (now.value === null) {
      return
    }
    const { basis, points, said } = now.value
    now.value = { ...state, basis, points: [...points, ...state.points], said: [...said, ...state.said] }

    if (OVER.has(state.stage)) {
      void judge(now.value)
    }
  }))

  return { now, findings, running, ...requestsOf(client, now, findings) }
}
