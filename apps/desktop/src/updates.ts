// The app's updates: newer releases on GitHub. One is looked for as the app starts and when the user asks, and fetched and
// installed only when the user says so. On macOS it is fetched by hand from the release's page (R8c: the app is not signed).

/** How the updates are. */
export type UpdateState
  = | { kind: 'idle' | 'checking' | 'current' }
    | { kind: 'available' | 'ready', version: string }
    | { kind: 'fetching', version: string, percent: number }
    | { kind: 'failed', why: string }

/** What the page may ask. */
export type UpdateAsk = 'state' | 'check' | 'fetch' | 'install'

/** What looks for updates (electron-updater's). */
export interface Updater {
  /** Looks for one. */
  checkForUpdates(): Promise<{ isUpdateAvailable: boolean, updateInfo: { version: string } } | null>
  /** Fetches the one found. */
  downloadUpdate(): Promise<unknown>
  /** Installs the one fetched and starts the app again. */
  quitAndInstall(): void
  /** Follows the fetching. */
  on(event: 'download-progress', listener: (progress: { percent: number }) => void): unknown
}

/** What the updates need of the app. */
export interface UpdateHost {
  /** What looks for them, or null when the app is not a packaged one. */
  updater: Updater | null
  /** Whether it can install them. */
  installs: boolean
  /** Tells the page. */
  tell(state: UpdateState): void
  /** Opens the page of the releases. */
  openPage(): void
}

const ASKS: readonly unknown[] = ['state', 'check', 'fetch', 'install'] satisfies UpdateAsk[]

/** The updates. */
export class Updates {
  #state: UpdateState = { kind: 'idle' }

  readonly #host: UpdateHost

  /**
   * Makes them.
   *
   * @param host what they need of the app
   */
  constructor(host: UpdateHost) {
    this.#host = host
    host.updater?.on('download-progress', ({ percent }) => {
      if (this.#state.kind === 'fetching') {
        this.#become({ ...this.#state, percent })
      }
    })
  }

  /**
   * Does what the page asks.
   *
   * @param raw what it asks
   */
  async ask(raw: unknown): Promise<void> {
    if (!ASKS.includes(raw)) {
      return
    }
    const asks: Record<UpdateAsk, () => Promise<void>> = {
      state: () => Promise.resolve(this.#host.tell(this.#state)),
      check: () => this.check(),
      fetch: () => this.#fetch(),
      install: () => Promise.resolve(this.#install()),
    }
    await asks[raw as UpdateAsk]()
  }

  /** Looks for an update, unless one is being looked for, fetched or is ready. */
  async check(): Promise<void> {
    const { updater } = this.#host
    if (updater === null || ['checking', 'fetching', 'ready'].includes(this.#state.kind)) {
      return
    }
    this.#become({ kind: 'checking' })
    await this.#attempt(async () => {
      const found = await updater.checkForUpdates()
      this.#become(found?.isUpdateAvailable === true
        ? { kind: 'available', version: found.updateInfo.version }
        : { kind: 'current' })
    })
  }

  /** Fetches the one found, or shows its page where it can't be installed. */
  async #fetch(): Promise<void> {
    const { updater, installs, openPage } = this.#host
    const state = this.#state
    if (updater === null || state.kind !== 'available') {
      return
    }
    if (!installs) {
      openPage()

      return
    }
    this.#become({ kind: 'fetching', version: state.version, percent: 0 })
    await this.#attempt(async () => {
      await updater.downloadUpdate()
      this.#become({ kind: 'ready', version: state.version })
    })
  }

  /** Installs the one fetched. */
  #install(): void {
    if (this.#state.kind === 'ready') {
      this.#host.updater?.quitAndInstall()
    }
  }

  /**
   * Tries something, and tells why it failed.
   *
   * @param work the work
   */
  async #attempt(work: () => Promise<void>): Promise<void> {
    try {
      await work()
    } catch (error) {
      this.#become({ kind: 'failed', why: (error instanceof Error ? error.message : String(error)).split('\n', 1)[0]! })
    }
  }

  /**
   * Keeps how the updates are, and tells the page.
   *
   * @param state how they are
   */
  #become(state: UpdateState): void {
    this.#state = state
    this.#host.tell(state)
  }
}
