// The telemetry budget (docs/ELECTRON-UI.md, "Testing"): the HUD's frame time with 4 vehicles at 50 Hz, in the built app. The
// simulator runs four vehicles on one link, each asked for ATTITUDE at 50 Hz; the frame path carries them to the window. A probe
// in the page times every requestAnimationFrame callback (the HUD's and the map's drawing from the frame path) and the interval
// between frames, and counts how often the HUD's horizon moved. The thresholds are generous (a slow CI machine passes); the
// numbers are printed and attached to the test's report.
import { fileURLToPath } from 'node:url'
import { type Page, _electron as electron, expect, test } from '@playwright/test'
import { choose, linkIs } from './choose'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))

/** How long the probe measures (ms). */
const MEASURE_MS = 4000

/** What the probe keeps in the page while it measures. */
interface Probe {
  /** The time in the requestAnimationFrame callbacks, by frame (ms). */
  draws: Record<number, number>
  /** The intervals between frames (ms). */
  intervals: number[]
  /** How many frames the HUD's horizon moved in. */
  moves: number
  /** Tasks longer than 50 ms. */
  longTasks: number
  /** Set to stop sampling. */
  stop: boolean
  /** The page's own requestAnimationFrame. */
  raf: (step: (time: number) => void) => number
  /** Puts the page's own requestAnimationFrame back, and stops observing. */
  restore: () => void
}

/** The part of the page's global scope the probe uses (the e2e tests are typed for Node). */
interface PageGlobal {
  requestAnimationFrame(step: (time: number) => void): number
  document: { querySelector(selector: string): { getAttribute(name: string): string | null } | null }
  PerformanceObserver: new (seen: (list: { getEntries(): unknown[] }) => void) => {
    observe(options: { entryTypes: string[] }): void
    disconnect(): void
  }
  performance: { now(): number }
  flightDeckProbe?: Probe
}

/** In the page: makes the probe, and times every requestAnimationFrame callback, summed per frame. */
function timeCallbacks(): void {
  const page = globalThis as unknown as PageGlobal
  const raf = page.requestAnimationFrame.bind(page)
  const probe: Probe = { draws: {}, intervals: [], moves: 0, longTasks: 0, stop: false, raf, restore: () => undefined }
  const observer = new page.PerformanceObserver(list => {
    probe.longTasks += list.getEntries().length
  })
  probe.restore = () => {
    page.requestAnimationFrame = raf
    observer.disconnect()
  }
  page.flightDeckProbe = probe
  observer.observe({ entryTypes: ['longtask'] })
  page.requestAnimationFrame = step => raf(time => {
    const start = page.performance.now()
    step(time)
    probe.draws[time] = (probe.draws[time] ?? 0) + page.performance.now() - start
  })
}

/** In the page: at every frame, notes the interval since the last and whether the HUD's horizon moved, until stopped. */
function sampleFrames(): void {
  const page = globalThis as unknown as PageGlobal
  const probe = page.flightDeckProbe!
  const at = { time: -1, roll: '' as string | null }
  const rollNow = (): string | null => page.document.querySelector('[data-hud="roll"]')?.getAttribute('transform') ?? null
  const sample = (time: number): void => {
    probe.intervals.push(at.time < 0 ? 0 : time - at.time)
    const roll = rollNow()
    probe.moves += roll === at.roll ? 0 : 1
    Object.assign(at, { time, roll })

    if (!probe.stop) {
      probe.raf(sample)
    }
  }
  probe.raf(sample)
}

/**
 * In the page: stops the probe and gives what it measured.
 *
 * @returns the probe's numbers
 */
function collect(): Pick<Probe, 'draws' | 'intervals' | 'moves' | 'longTasks'> {
  const probe = (globalThis as unknown as PageGlobal).flightDeckProbe!
  probe.stop = true
  probe.restore()
  const { draws, intervals, moves, longTasks } = probe

  return { draws, intervals: intervals.slice(1), moves, longTasks }
}

/**
 * A percentile of some numbers.
 *
 * @param values the numbers
 * @param p the percentile (0 … 1)
 * @returns the value
 */
function percentile(values: number[], p: number): number {
  const sorted = values.toSorted((a, b) => a - b)

  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0
}

/** What the probe measured. */
interface Budget {
  /** Animation frames seen. */
  frames: number
  /** The interval between frames (ms): median, 95th percentile, longest. */
  intervalP50: number
  intervalP95: number
  intervalMax: number
  /** The time in the requestAnimationFrame callbacks per frame (ms): mean, 95th percentile, longest. */
  drawMean: number
  drawP95: number
  drawMax: number
  /** How many times a second the HUD's horizon moved. */
  hudUpdatesPerSecond: number
  /** Tasks longer than 50 ms in the window while measuring. */
  longTasks: number
}

/**
 * Measures the window for a while: every requestAnimationFrame callback is timed (the drawing loops ask for their next frame
 * at each frame, so they are all caught from the next one on), and the HUD's horizon is sampled at every frame.
 *
 * @param window the window
 * @param ms how long to measure
 * @returns the numbers
 */
async function measure(window: Page, ms: number): Promise<Budget> {
  await window.evaluate(timeCallbacks)
  await window.evaluate(sampleFrames)
  await window.waitForTimeout(ms)
  const { draws, intervals, moves, longTasks } = await window.evaluate(collect)
  const costs = Object.values(draws)

  return {
    frames: intervals.length,
    intervalP50: percentile(intervals, 0.5),
    intervalP95: percentile(intervals, 0.95),
    intervalMax: percentile(intervals, 1),
    drawMean: costs.reduce((a, b) => a + b, 0) / Math.max(1, costs.length),
    drawP95: percentile(costs, 0.95),
    drawMax: percentile(costs, 1),
    hudUpdatesPerSecond: moves / (ms / 1000),
    longTasks,
  }
}

test('draws the HUD within budget with 4 simulated vehicles at 50 Hz on the frame path', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await linkIs(window, 'Not connected')
    await window.locator('[data-command-button="link.connect.ask"]').click()
    await choose(window.locator('[data-arg="kind"]'), 0)
    await window.locator('[data-arg="vehicles"] input').fill('4')
    await window.locator('dialog [data-answer="yes"]').click()
    await linkIs(window, 'Connected to the simulator, vehicle 1')
    await window.getByTestId('vehicle-select').locator('input').click()
    await expect(window.getByTestId('vehicle-select').getByRole('option')).toHaveCount(4)
    await window.keyboard.press('Escape')
    await expect(window.locator('[data-hud="roll"]')).toBeAttached()
    // Let the vehicles' rates settle (each is asked for ATTITUDE at 50 Hz as it is heard).
    await window.waitForTimeout(1000)
    const budget = await measure(window, MEASURE_MS)
    const numbers = Object.entries(budget).map(([name, value]) => `${name}=${Number(value.toFixed(2))}`).join(' ')
    console.log(`HUD budget, 4 vehicles at 50 Hz: ${numbers}`)
    test.info().annotations.push({ type: 'budget', description: numbers })

    // The window keeps drawing: frames come at least 20 times a second, at the 95th percentile.
    expect(budget.intervalP95).toBeLessThan(50)
    // Drawing from the frame path is cheap: well under a millisecond a frame on a desktop, 4 ms allowed.
    expect(budget.drawMean).toBeLessThan(4)
    // The horizon moves faster than the reactive path's 10 Hz: the frame path carries the 50 Hz attitude.
    expect(budget.hudUpdatesPerSecond).toBeGreaterThan(20)
  } finally {
    await app.close()
  }
})

test('selects another vehicle from the connection bar, and the link follows it', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect.ask"]').click()
    await choose(window.locator('[data-arg="kind"]'), 0)
    await window.locator('[data-arg="vehicles"] input').fill('2')
    await window.locator('dialog [data-answer="yes"]').click()
    await window.getByTestId('vehicle-select').locator('input').click()
    await expect(window.getByTestId('vehicle-select').getByRole('option')).toHaveCount(2)
    await window.keyboard.press('Escape')
    await choose(window.getByTestId('vehicle-select'), 'Vehicle 2')
    await linkIs(window, 'Connected to the simulator, vehicle 2')
    await expect(window.getByTestId('hud-mode')).toHaveText(/^[A-Z_]+$/u)
  } finally {
    await app.close()
  }
})
