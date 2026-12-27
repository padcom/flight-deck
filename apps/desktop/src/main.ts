// The main process: one window for the UI, one utility process for the backend, and two MessageChannels between them: the
// contract's, and the frame path's (docs/ELECTRON-UI.md, "Telemetry: two paths"). The main process only connects them; it
// carries none of their traffic.
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  app, BrowserWindow, ipcMain, Menu, MessageChannelMain, net, protocol, safeStorage, shell, utilityProcess, type UtilityProcess,
} from 'electron'
import { autoUpdater } from 'electron-updater'
import { DeviceChoice } from './bluetooth'
import {
  CHOSEN_MESSAGE, DEVICES_MESSAGE, DEVICE_MESSAGE, MENU_MESSAGE, PORT_MESSAGE, SECRET_MESSAGE, UPDATE_ASK_MESSAGE, UPDATE_MESSAGE,
} from './channel'
import { type WindowMenu, appMenu, readMenu } from './menu'
import { secret } from './secrets'
import { UNSEEN, hideAll, show } from './unseen'
import { type Updater, Updates } from './updates'
import { UI_ORIGIN, UI_SCHEME, uiFile } from './ui'

/** Where the UI is: Vite's dev server during development, the built files otherwise. */
const devServerUrl = process.env.FLIGHT_DECK_UI_URL

/** The UI's page, and the empty page a docking panel's own window opens. */
const UI_URL = devServerUrl ?? `${UI_ORIGIN}/index.html`
const POPOUT_URL = new URL('popout.html', UI_URL).href

/** Where the releases are. */
const RELEASES_URL = 'https://github.com/padcom/flight-deck/releases/latest'

/** What the command line has the app connect to (`--connect=udp:14550`), for the UI. */
const CONNECT = app.commandLine.getSwitchValue('connect')
const START = `?${new URLSearchParams({
  ...CONNECT !== '' && { connect: CONNECT },
  // The tests are not asked what a first start asks.
  ...process.env.FLIGHT_DECK_FIRST_START === '0' && { first: 'no' },
  // The tests' language, whatever the computer's is.
  ...process.env.FLIGHT_DECK_LANGUAGE && { language: process.env.FLIGHT_DECK_LANGUAGE },
}).toString()}`

const BACKGROUND = '#0a0f14'

// The tests' own folder for settings and logs, so that they never change the user's.
if (process.env.FLIGHT_DECK_PROFILE && !app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', process.env.FLIGHT_DECK_PROFILE)
}

hideAll()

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
      const overrideBrowserWindowOptions = { backgroundColor: BACKGROUND, autoHideMenuBar: true, show: !UNSEEN }

      return { action: 'allow', overrideBrowserWindowOptions }
    }

    if (url.startsWith('https://')) {
      void shell.openExternal(url)
    }

    return { action: 'deny' }
  })
}

/**
 * Gives the application its menu.
 *
 * @param window the window whose panels the menu has
 * @param menu what its Window menu shows, or null until the page said
 */
function setMenu(window: BrowserWindow, menu: WindowMenu | null): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate(appMenu(process.platform === 'darwin', menu, id => {
    if (!window.isDestroyed()) {
      window.webContents.send(CHOSEN_MESSAGE, id)
    }
  })))
}

/**
 * Keeps the menu as the page says.
 *
 * @param window the window
 */
function followMenu(window: BrowserWindow): void {
  setMenu(window, null)
  ipcMain.on(MENU_MESSAGE, (event, raw: unknown) => {
    const menu = event.sender === window.webContents ? readMenu(raw) : null
    if (menu !== null) {
      setMenu(window, menu)
    }
  })
}

/**
 * What looks for updates: a packaged app has them.
 *
 * @returns it, or null
 */
function updaterOf(): Updater | null {
  if (!app.isPackaged) {
    return null
  }
  // What it fetches and installs is the user's to say.
  Object.assign(autoUpdater, { autoDownload: false, autoInstallOnAppQuit: false, logger: null })

  return autoUpdater
}

/**
 * Looks for updates, and does what the page asks of them.
 *
 * @param window the window
 */
function followUpdates(window: BrowserWindow): void {
  const updates = new Updates({
    updater: updaterOf(),
    installs: process.platform !== 'darwin',
    openPage: () => void shell.openExternal(RELEASES_URL),
    tell: state => {
      if (!window.isDestroyed()) {
        window.webContents.send(UPDATE_MESSAGE, state)
      }
    },
  })
  ipcMain.on(UPDATE_ASK_MESSAGE, (event, raw: unknown) => {
    if (event.sender === window.webContents) {
      void updates.ask(raw)
    }
  })
  void updates.check()
}

/** ST's bootloader, to which the page writes firmware (DFU). */
const [DFU_VENDOR, DFU_PRODUCT] = [0x0483, 0xDF11]

/**
 * Lets the page have the USB devices it writes firmware to, and no others.
 *
 * @param window the window
 */
function allowDfu(window: BrowserWindow): void {
  window.webContents.session.setDevicePermissionHandler(({ deviceType, device, origin }) => {
    const { vendorId, productId } = device as { vendorId?: number, productId?: number }

    return [
      deviceType === 'usb', vendorId === DFU_VENDOR, productId === DFU_PRODUCT, new URL(UI_URL).href.startsWith(origin),
    ].every(Boolean)
  })
}

/**
 * Has the page choose the Bluetooth device it asked for.
 *
 * @param window the window
 */
function followBluetooth(window: BrowserWindow): void {
  const choice = new DeviceChoice(devices => window.webContents.send(DEVICES_MESSAGE, devices))
  window.webContents.on('select-bluetooth-device', (event, devices, answer) => {
    event.preventDefault()
    choice.found(devices, answer)
  })
  ipcMain.on(DEVICE_MESSAGE, (event, id: unknown) => {
    if (event.sender === window.webContents) {
      choice.choose(id)
    }
  })
}

/** Starts the backend and opens the window, joined by a fresh channel. */
function open(): void {
  const backend = startBackend()
  const window = createWindow()
  limitWindows(window)
  allowDfu(window)
  followBluetooth(window)
  followMenu(window)
  followUpdates(window)
  ipcMain.handle(SECRET_MESSAGE, (event, raw: unknown) => (
    event.sender === window.webContents ? secret(safeStorage, raw) : null))
  const contract = new MessageChannelMain()
  const frames = new MessageChannelMain()
  backend.postMessage(null, [contract.port1, frames.port1])
  window.webContents.once('did-finish-load', () => {
    window.webContents.postMessage(PORT_MESSAGE, null, [contract.port2, frames.port2])
  })
  window.once('ready-to-show', () => show(window))
  window.on('closed', () => {
    backend.kill()
    BrowserWindow.getAllWindows().forEach(other => other.close())
  })

  void window.loadURL(`${UI_URL}${START}`)
}

app.on('window-all-closed', () => app.quit())

void app.whenReady().then(() => {
  serveUi()
  open()
})
