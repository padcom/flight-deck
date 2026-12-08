// The app unseen, for the end-to-end tests: its windows are there and drawn, but can't be seen, clicked or focused, so that
// whoever works on the same computer isn't disturbed. The tests reach the pages by themselves.
import { app, type BrowserWindow } from 'electron'

/** Whether it is so. */
export const UNSEEN = process.env.FLIGHT_DECK_UNSEEN === '1'

/**
 * Shows a window that has something to show.
 *
 * @param window the window
 */
export function show(window: BrowserWindow): void {
  if (UNSEEN) {
    window.showInactive()
  } else {
    window.show()
  }
}

/** Has every window unseen, and nothing heard, if the app is to be. */
export function hideAll(): void {
  if (!UNSEEN) {
    return
  }

  app.commandLine.appendSwitch('mute-audio')
  app.commandLine.appendSwitch('disable-speech-synthesis-api')

  if (process.platform === 'darwin') {
    // An app that is never the one in front.
    app.setActivationPolicy('prohibited')
  }
  app.on('browser-window-created', (_, window) => {
    window.setOpacity(0)
    window.setIgnoreMouseEvents(true)
    window.setFocusable(false)
    // (a panel's own window is shown by no one else)
    window.webContents.once('did-finish-load', () => show(window))
  })
}
