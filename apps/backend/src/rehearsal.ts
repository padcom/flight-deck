// Rehearses a mission: starts ArduPilot's simulator (a program of the user's) with the vehicle's parameters, writes the mission
// to the simulated vehicle, has it fly, and tells where it was. It is reached over a link of its own, on this computer: nothing
// is sent to the vehicle that is connected.
import type {
  ControlOutcome, MissionItem, MissionKind, RehearsalKind, RehearsalPoint, RehearsalSetup, RehearsalState, VehicleMessage,
} from '@flight-deck/contract'
import { GlobalPositionInt, type Received } from '@flight-deck/mavlink'
import type { VehicleState } from '@flight-deck/vehicle'
import { type ChildProcess, spawn } from 'node:child_process'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { basename, dirname, extname, isAbsolute, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { act } from './actions'
import { VehicleLink } from './link'
import { Missions } from './missions'
import { openerWith } from './openers'
import { DONE, refusal } from './outcomes'
import { MODELS, PROGRAMS, rehearsalParams } from './rehearsalParams'
import type { Terrain } from './terrain'
import { TerrainAnswers } from './terrainAnswers'

/** Which of the simulators that can run at once it is, and the port that one is heard at. */
const INSTANCE = 37
const PORT = 5760 + INSTANCE * 10

/** How much faster than it is the time goes. */
const SPEEDUP = 20

/** How often it is looked at how the flight goes, and that is told (ms). */
const LOOK_MS = 250

/** How long the simulator, and then the vehicle, may take to be ready (ms). */
const READY_MS = 60_000

/** How long arming is tried (ms). */
const ARM_MS = 30_000

/** The worst severity that is only listed (MAV_SEVERITY_WARNING). */
const WARNING = 4

/** A vehicle that has nothing more to do is let be for as long as this (s, by its clock). */
const STILL_S = 30

/** How near it is to where it stays, and to where it returned to when it circles there (m). */
const STILL_M = 30
const CIRCLE_M = 200

/** How slowly a vehicle moves that stays where it is (m/s). */
const STILL_MS = 0.5

/** The modes a vehicle of each kind is armed in: one that flies its mission at once is armed in AUTO. */
const ARMED_IN: Readonly<Record<RehearsalKind, number>> = { copter: 4, plane: 10, quadplane: 10, rover: 15, sub: 4 }

/** Those that are not told to begin: they do when they are armed. */
const BEGIN: ReadonlySet<RehearsalKind> = new Set(['plane', 'quadplane'])

/** Why a rehearsal does not go on. */
class RehearsalError extends Error {
  /**
   * Why.
   *
   * @param key the message
   * @param params what fills it in
   */
  constructor(readonly key: string, readonly params: Record<string, string | number> = {}) {
    super(key)
  }
}

/** A rehearsal under way. */
interface Run {
  setup: RehearsalSetup
  child: ChildProcess
  folder: string
  link: VehicleLink
  /** When it was armed (s, by its own clock), or null. */
  armed: number | null
  /** The last place. */
  last: RehearsalPoint | null
  /** Until when there was something to do (s). */
  still: number
  points: RehearsalPoint[]
  said: string[]
  /** Every text it said lately. */
  texts: string[]
  /** Whether it is to end. */
  ended: boolean
  /** Whether the simulator is no more. */
  gone: boolean
}

/**
 * The simulator's program for a kind of vehicle: the one named, or that of the kind next to it.
 *
 * @param program the program named
 * @param kind the kind
 * @returns the program
 */
export function programOf(program: string, kind: RehearsalKind): string {
  const [name, extension] = [PROGRAMS[kind], extname(program)]

  return basename(program, extension).toLowerCase() === name ? program : join(dirname(program), name + extension)
}

/**
 * Whether there is a file.
 *
 * @param path the file
 * @returns true when there is
 */
async function isThere(path: string): Promise<boolean> {
  try {
    await access(path)

    return true
  } catch {
    return false
  }
}

/**
 * Whether nothing listens at the simulator's port: what would be reached there would not be the simulator.
 *
 * @returns true when nothing does
 */
function isFree(): Promise<boolean> {
  return new Promise(resolve => {
    const server = createServer()
    server.once('error', () => resolve(false))
    server.listen(PORT, '0.0.0.0', () => server.close(() => resolve(true)))
  })
}

/**
 * Looks again and again whether something is so.
 *
 * @param run the rehearsal
 * @param ms for how long
 * @param is what
 * @returns whether it came to be
 */
async function becomes(run: Run, ms: number, is: () => boolean | Promise<boolean>): Promise<boolean> {
  const end = Date.now() + ms
  let so = await is()

  while (!so && Date.now() < end && !run.ended) {
    // eslint-disable-next-line no-await-in-loop -- one after the other
    await delay(LOOK_MS)
    // eslint-disable-next-line no-await-in-loop -- one after the other
    so = await is()
  }

  return so
}

/**
 * Ends the simulator of a rehearsal.
 *
 * @param run the rehearsal
 */
async function endOf(run: Run): Promise<void> {
  const { child } = run
  const gone = new Promise(resolve => {
    child.once('exit', resolve)
  })
  const there = !run.gone
  run.ended = true
  child.kill()

  if (there) {
    await Promise.race([gone, delay(5000)])
  }
}

/**
 * How long it has flown.
 *
 * @param run the rehearsal
 * @returns seconds, as of the last place (-1 before that)
 */
function timeOf(run: Run): number {
  return run.last === null ? -1 : run.last.t
}

/**
 * Whether the simulated vehicle is armed.
 *
 * @param run the rehearsal
 * @returns true when it is
 */
function isArmed(run: Run): boolean {
  return run.link.vehicle().heartbeat?.armed === true
}

/**
 * Whether the simulated vehicle is no longer heard.
 *
 * @param run the rehearsal
 * @returns true when it is not
 */
function isLost(run: Run): boolean {
  return run.ended || run.link.state().kind !== 'connected'
}

/**
 * Where the simulated vehicle is.
 *
 * @param run the rehearsal
 * @param message what it says
 * @returns it
 */
function pointOf(run: Run, message: GlobalPositionInt): RehearsalPoint {
  const { heartbeat, values } = run.link.vehicle()
  const now = message.timeBootMs / 1000
  run.armed ??= now

  return {
    t: now - run.armed, lat: message.lat / 1e7, lon: message.lon / 1e7, alt: message.relativeAlt / 1000,
    sea: message.alt / 1000, wp: values.wpNumber ?? 0, mode: heartbeat!.modeName,
  }
}

/**
 * How long a vehicle is let be that has nothing more to do: its mission is over and it stays where it is, or it circles where it
 * returned to.
 *
 * @param last where it was last
 * @param state how it is
 * @param items how many items its mission has
 * @returns seconds, or null when it has something to do
 */
export function letBe(last: RehearsalPoint, state: Pick<VehicleState, 'hud' | 'values'>, items: number): number | null {
  const { groundspeed, climb } = { groundspeed: Infinity, climb: Infinity, ...state.hud }
  const { wpDist: near } = { wpDist: Infinity, ...state.values }
  const stays = [last.wp >= items, groundspeed < STILL_MS, Math.abs(climb) < STILL_MS / 2, near < STILL_M]
  if (stays.every(Boolean)) {
    return STILL_S
  }

  return last.mode !== 'AUTO' && near < CIRCLE_M ? 4 * STILL_S : null
}

/** Rehearses missions. */
export class Rehearsal {
  private run: Run | null = null
  private busy = false

  /**
   * Rehearses missions.
   *
   * @param folder where the simulator keeps its files meanwhile
   * @param terrain the ground's heights
   * @param tell hears how it goes
   */
  constructor(
    private readonly folder: string,
    private readonly terrain: Terrain,
    private readonly tell: (state: RehearsalState) => void,
  ) {}

  /**
   * Begins one.
   *
   * @param setup the mission, and the vehicle
   * @returns whether it began
   */
  async start(setup: RehearsalSetup): Promise<ControlOutcome> {
    if (this.busy) {
      return refusal('rehearsal.reason.running')
    }
    this.busy = true
    const program = programOf(setup.program, setup.kind)
    const why = await this.objection(program)
    if (why !== null) {
      this.busy = false

      return why
    }
    void this.fly(await this.launch(setup, program))

    return DONE
  }

  /**
   * Why a simulator can't be started.
   *
   * @param program the simulator
   * @returns why, or null
   */
  private async objection(program: string): Promise<ControlOutcome | null> {
    const there = isAbsolute(program) && await isThere(program)
    if (!there) {
      return refusal('rehearsal.reason.program', { program })
    }

    return await isFree() ? null : refusal('rehearsal.reason.port', { port: PORT })
  }

  /**
   * Ends it.
   *
   * @returns done
   */
  stop(): ControlOutcome {
    if (this.run !== null) {
      this.run.ended = true
      this.run.child.kill()
    }

    return DONE
  }

  /**
   * Starts the simulator.
   *
   * @param setup the rehearsal
   * @param program the simulator
   * @returns the rehearsal
   */
  private async launch(setup: RehearsalSetup, program: string): Promise<Run> {
    await mkdir(this.folder, { recursive: true })
    const folder = await mkdtemp(join(this.folder, 'rehearsal-'))
    const defaults = join(folder, 'rehearsal.parm')
    await writeFile(defaults, rehearsalParams(setup))
    const { lat, lon } = setup.home
    // (the simulated Sub dives only from the level of the sea)
    const alt = setup.kind === 'sub' ? 0 : setup.home.alt
    const child = spawn(program, [
      '--model',
      MODELS[setup.kind],
      '--home',
      `${lat},${lon},${alt},0`,
      '--speedup',
      String(SPEEDUP),
      `-I${INSTANCE}`,
      '--defaults',
      defaults,
    ], { cwd: folder, shell: false, stdio: 'ignore' })
    const run: Run = {
      setup, child, folder, armed: null, last: null, still: 0, points: [], said: [], texts: [], ended: false, gone: false,
      link: new VehicleLink(openerWith(() => Promise.reject(new Error('no simulator'))), {
        state: () => undefined, vehicle: () => undefined, message: message => this.heard(run, message),
      }, { heardWithinMs: 5000 }),
    }
    this.follow(run)
    this.run = run

    return run
  }

  /**
   * Notes when the simulator is no more.
   *
   * @param run the rehearsal
   */
  private follow(run: Run): void {
    const ended = (): void => {
      run.gone = true
      run.ended = true
    }
    run.child.once('exit', ended)
    run.child.once('error', ended)
  }

  /**
   * Has the mission flown, and tells how that went.
   *
   * @param run the rehearsal
   */
  private async fly(run: Run): Promise<void> {
    const answers = new TerrainAnswers(run.link, this.terrain)
    let result: Omit<RehearsalState, 'points' | 'said'>
    try {
      this.say(run, { stage: 'starting' })
      await this.connect(run)
      answers.follow()
      this.say(run, { stage: 'writing' })
      await this.write(run)
      await this.begin(run)
      result = await this.watch(run)
    } catch (error) {
      result = this.failure(run, error)
    }
    const stopped = run.ended && run.child.killed
    await run.link.disconnect()
    answers.stop()
    await endOf(run)
    this.run = null
    this.busy = false
    this.say(run, stopped ? { stage: 'stopped' } : result)
    await rm(run.folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }

  /**
   * Why a rehearsal failed.
   *
   * @param run the rehearsal
   * @param error what was thrown
   * @returns the state
   */
  private failure(run: Run, error: unknown): Omit<RehearsalState, 'points' | 'said'> {
    if (run.ended) {
      return { stage: 'failed', reasonKey: 'rehearsal.reason.silent' }
    }

    return error instanceof RehearsalError
      ? { stage: 'failed', reasonKey: error.key, reasonParams: error.params }
      : { stage: 'failed', reasonKey: 'rehearsal.reason.error', reasonParams: { error: String(error) } }
  }

  /**
   * Connects to the simulated vehicle, and waits until it knows where it is.
   *
   * @param run the rehearsal
   */
  private async connect(run: Run): Promise<void> {
    const { link } = run
    const target = { kind: 'tcp', host: '127.0.0.1', port: PORT } as const
    const heard = await becomes(run, READY_MS, async () => (await link.connect(target)).kind === 'connected')
    if (!heard) {
      throw new RehearsalError('rehearsal.reason.silent')
    }
    link.connection()!.conn.on(r => this.received(run, r))

    if (!await becomes(run, READY_MS, () => link.vehicle().home !== null && link.vehicle().values.prearmReady === 1)) {
      throw new RehearsalError('rehearsal.reason.notReady', { why: run.texts.join(', ') })
    }
  }

  /**
   * Writes the mission, the fences and the rally points to the simulated vehicle.
   *
   * @param run the rehearsal
   */
  private async write(run: Run): Promise<void> {
    const missions = new Missions(run.link, () => undefined)
    const put = async (kind: MissionKind, items: MissionItem[]): Promise<void> => {
      const outcome = items.length === 0 ? DONE : await missions.write(items, kind)
      if (!outcome.ok) {
        throw new RehearsalError(outcome.reasonKey, outcome.reasonParams ?? {})
      }
    }
    await put('fence', run.setup.fence)
    await put('rally', run.setup.rally)
    await put('mission', run.setup.mission)
  }

  /**
   * Arms the simulated vehicle and has it begin.
   *
   * @param run the rehearsal
   */
  private async begin(run: Run): Promise<void> {
    const { link, setup: { kind } } = run
    const armed = await becomes(run, ARM_MS, async () => {
      const mode = await link.control(control => control.setMode(ARMED_IN[kind]))
      // (a Sub is armed without knowing where it is, and then can't begin)
      const arming = mode.ok ? await link.control(control => control.arm()) : mode

      return arming.ok && becomes(run, 1000, () => isArmed(run))
    })
    if (!armed) {
      throw new RehearsalError('rehearsal.reason.notReady', { why: run.texts.join(', ') })
    }
    const begun = BEGIN.has(kind) ? DONE : await act(link, { do: 'missionStart' })
    if (!begun.ok) {
      throw new RehearsalError('rehearsal.reason.notReady', { why: run.texts.join(', ') })
    }
  }

  /**
   * Waits until the flight is over.
   *
   * @param run the rehearsal
   * @returns how it ended
   */
  private async watch(run: Run): Promise<Omit<RehearsalState, 'points' | 'said'>> {
    let end = this.endOf(run)
    while (end === null) {
      this.say(run, { stage: 'flying' })
      // eslint-disable-next-line no-await-in-loop -- one after the other
      await delay(LOOK_MS)
      end = this.endOf(run)
    }

    return { stage: 'done', end, time: end === 'still' ? run.still : timeOf(run) }
  }

  /**
   * How a flight ended.
   *
   * @param run the rehearsal
   * @returns how, or null while it goes on
   */
  private endOf(run: Run): NonNullable<RehearsalState['end']> | null {
    if (isLost(run)) {
      throw new RehearsalError('rehearsal.reason.silent')
    }
    const ends = [
      [!isArmed(run), 'landed'], [this.isStill(run), 'still'], [timeOf(run) > run.setup.most, 'long'], [true, null],
    ] as const

    return ends.find(([is]) => is)![1]
  }

  /**
   * Whether the simulated vehicle has had nothing more to do for a while.
   *
   * @param run the rehearsal
   * @returns true when it has
   */
  private isStill(run: Run): boolean {
    const { last, link, setup } = run
    if (last === null) {
      return false
    }
    const seconds = letBe(last, link.vehicle(), setup.mission.length)
    run.still = seconds === null ? last.t : Math.min(run.still, last.t)

    return seconds !== null && last.t - run.still > seconds
  }

  /**
   * Notes where the simulated vehicle is, once it is armed.
   *
   * @param run the rehearsal
   * @param r a message
   */
  private received(run: Run, r: Received): void {
    const { message } = r
    if (!(message instanceof GlobalPositionInt && isArmed(run))) {
      return
    }
    const point = pointOf(run, message)
    if (point.t >= timeOf(run) + 1) {
      run.last = point
      run.points.push(point)
    }
  }

  /**
   * Notes what the simulated vehicle says.
   *
   * @param run the rehearsal
   * @param message the message
   */
  private heard(run: Run, message: VehicleMessage): void {
    run.texts = [...run.texts, message.text].slice(-3)

    if (message.severity <= WARNING && run.armed !== null) {
      run.said.push(message.text)
    }
  }

  /**
   * Tells how it goes.
   *
   * @param run the rehearsal
   * @param state how
   */
  private say(run: Run, state: Omit<RehearsalState, 'points' | 'said'>): void {
    this.tell({ ...state, points: run.points.splice(0), said: run.said.splice(0) })
  }
}
