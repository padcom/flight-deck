// The main process: one window for the UI, one utility process for the backend, and two MessageChannels between them: the
// contract's, and the frame path's (docs/ELECTRON-UI.md, "Telemetry: two paths"). The main process only connects them; it
// carries none of their traffic.
import path from 'node:path'
import { app, BrowserWindow, MessageChannelMain, utilityProcess, type UtilityProcess } from 'electron'
import { PORT_MESSAGE } from './channel'

/** Where the UI is: Vite's dev server during development, the built files otherwise. */
const devServerUrl = process.env.FLIGHT_DECK_UI_URL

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
    backgroundColor: '#0a0f14',
    title: 'Flight Deck',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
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
  const contract = new MessageChannelMain()
  const frames = new MessageChannelMain()
  backend.postMessage(null, [contract.port1, frames.port1])
  window.webContents.once('did-finish-load', () => {
    window.webContents.postMessage(PORT_MESSAGE, null, [contract.port2, frames.port2])
  })
  window.once('ready-to-show', () => window.show())
  window.on('closed', () => backend.kill())

  if (devServerUrl === undefined) {
    void window.loadFile(path.join(__dirname, 'ui', 'index.html'))
  } else {
    void window.loadURL(devServerUrl)
  }
}

app.on('window-all-closed', () => app.quit())

void app.whenReady().then(open)
