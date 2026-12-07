// The main process: one window for the UI, one utility process for the backend, and two MessageChannels between them: the
// contract's, and the frame path's (docs/ELECTRON-UI.md, "Telemetry: two paths"). The main process only connects them; it
// carries none of their traffic.
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, MessageChannelMain, net, protocol, shell, utilityProcess, type UtilityProcess } from 'electron'
import { PORT_MESSAGE } from './channel'
import { UI_ORIGIN, UI_SCHEME, uiFile } from './ui'

/** Where the UI is: Vite's dev server during development, the built files otherwise. */
const devServerUrl = process.env.FLIGHT_DECK_UI_URL

/** The UI's page, and the empty page a docking panel's own window opens. */
const UI_URL = devServerUrl ?? `${UI_ORIGIN}/index.html`
const POPOUT_URL = new URL('popout.html', UI_URL).href

const BACKGROUND = '#0a0f14'

// The built UI has an address of its own rather than file:, which has no origin: a panel's own window must be of the page's.
protocol.registerSchemesAsPrivileged([{ scheme: UI_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }])

/** Serves the built UI at its address. */
function serveUi(): void {
  const root = path.join(__dirname, 'ui')
  protocol.handle(UI_SCHEME, request => {
    const file = uiFile(root, request.url)

    return file === null ? new Response(null, { status: 404 }) : net.fetch(pathToFileURL(file).href)
  })
}

/**
 * Starts the backend in a utility process.
 *
 * @returns the process
 */
function startBackend(): UtilityProcess {
  return utilityProcess.fork(path.join(__dirname, 'backend.cjs'), [], {
    serviceName: 'Flight Deck backend',
    env: {
      ...process.env,
      FLIGHT_DECK_VERSION: app.getVersion(),
      // The user's cache folder: ArduPilot's parameter definitions (GPL data, fetched at run time) are kept there.
      // Where the links to the vehicles are recorded.
      FLIGHT_DECK_LOGS: path.join(app.getPath('userData'), 'logs'),
      FLIGHT_DECK_CACHE: path.join(app.getPath('sessionData'), 'cache'),
    },
  })
}

/**
 * Creates the main window, hidden until it has something to show.
 *
 * @returns the window
 */
function createWindow(): BrowserWindow {
  return new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: BACKGROUND,
    title: 'Flight Deck',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // A panel in a window of its own is drawn by this page, also while this window is covered.
      backgroundThrottling: false,
    },
  })
}

/**
 * Lets the page open only its panels' own windows; a web link opens in the browser.
 *
 * @param window the window
 */
function limitWindows(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url === POPOUT_URL) {
      return { action: 'allow', overrideBrowserWindowOptions: { backgroundColor: BACKGROUND, autoHideMenuBar: true } }
    }

    if (url.startsWith('https://')) {
      void shell.openExternal(url)
    }

    return { action: 'deny' }
  })
}

/** Who asks for map tiles: OpenStreetMap refuses requests that don't say (its tile usage policy). */
const TILE_HEADERS = {
  'User-Agent': `FlightDeck/${app.getVersion()} (+https://github.com/padcom/flight-deck)`,
  'Referer': 'https://github.com/padcom/flight-deck',
}

/**
 * Names the app on the map's tile requests. A stop-gap until the backend serves the tiles (packages/tiles, with its
 * cache), when the page stops asking the tile server itself.
 *
 * @param window the window
 */
function identifyTileRequests(window: BrowserWindow): void {
  window.webContents.session.webRequest.onBeforeSendHeaders(
    { urls: ['https://tile.openstreetmap.org/*'] },
    (details, done) => done({ requestHeaders: { ...details.requestHeaders, ...TILE_HEADERS } }),
  )
}

/** Starts the backend and opens the window, joined by a fresh channel. */
function open(): void {
  const backend = startBackend()
  const window = createWindow()
  identifyTileRequests(window)
  limitWindows(window)
  const contract = new MessageChannelMain()
  const frames = new MessageChannelMain()
  backend.postMessage(null, [contract.port1, frames.port1])
  window.webContents.once('did-finish-load', () => {
    window.webContents.postMessage(PORT_MESSAGE, null, [contract.port2, frames.port2])
  })
  window.once('ready-to-show', () => window.show())
  window.on('closed', () => {
    backend.kill()
    BrowserWindow.getAllWindows().forEach(other => other.close())
  })

  void window.loadURL(UI_URL)
}

app.on('window-all-closed', () => app.quit())

void app.whenReady().then(() => {
  serveUi()
  open()
})
