// An ArduPilot that flies in a simulation on this computer (SITL): a program of the user's, started without a shell.
import type { ControlOutcome, SitlSetup, SitlState } from '@flight-deck/contract'
import { type ChildProcess, spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { DONE, refusal } from './outcomes'

/** How many lines are kept. */
const LINES = 50

/**
 * What the program is started with.
 *
 * @param setup the simulation
 * @returns its arguments
 */
export function sitlArgs(setup: SitlSetup): string[] {
  const { model, lat, lon, alt, speedup, defaults } = setup
  const named = ['--model', model, '--home', `${lat},${lon},${alt},0`, '--speedup', String(speedup), '-I0']

  return defaults === '' ? named : [...named, '--defaults', defaults]
}

/** The simulation. */
export class Sitl {
  private child: ChildProcess | null = null
  private lines: string[] = []

  /**
   * The simulation.
   *
   * @param folder where it keeps its files (null: there is no such place)
   * @param tell hears how it goes
   */
  constructor(private readonly folder: string | null, private readonly tell: (state: SitlState) => void) {}

  /**
   * Starts it.
   *
   * @param setup the simulation
   * @returns how it went
   */
  async start(setup: SitlSetup): Promise<ControlOutcome> {
    const why = this.objection(setup)
    if (why !== null) {
      return refusal(why)
    }
    const cwd = join(this.folder!, 'sitl')
    await mkdir(cwd, { recursive: true })
    const child = spawn(setup.program, sitlArgs(setup), { cwd, shell: false })
    this.child = child
    this.lines = []
    child.stdout.on('data', (data: Buffer) => this.said(data.toString()))
    child.stderr.on('data', (data: Buffer) => this.said(data.toString()))
    child.once('exit', code => this.ended(child, `exit ${code}`))

    return new Promise(resolve => {
      child.once('spawn', () => {
        this.said('')
        resolve(DONE)
      })
      child.once('error', error => {
        this.ended(child, String(error))
        resolve(refusal('sitl.reason.failed', { error: String(error) }))
      })
    })
  }

  /**
   * Stops it.
   *
   * @returns done
   */
  stop(): ControlOutcome {
    this.child?.kill()

    return DONE
  }

  /**
   * Why it can't be started.
   *
   * @param setup the simulation
   * @returns the message, or null
   */
  private objection(setup: SitlSetup): string | null {
    if (this.child !== null) {
      return 'sitl.reason.running'
    }

    return this.folder !== null && isAbsolute(setup.program) ? null : 'sitl.reason.program'
  }

  /**
   * Notes what it says.
   *
   * @param text the text
   */
  private said(text: string): void {
    this.lines = [...this.lines, ...text.split('\n').filter(line => line.trim() !== '')].slice(-LINES)
    this.tell({ running: this.child !== null, lines: this.lines })
  }

  /**
   * It ended.
   *
   * @param child the program
   * @param why how
   */
  private ended(child: ChildProcess, why: string): void {
    if (this.child === child) {
      this.child = null
      this.said(why)
    }
  }
}
