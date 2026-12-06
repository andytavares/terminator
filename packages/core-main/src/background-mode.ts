import { app, BrowserWindow, type BrowserWindowConstructorOptions } from 'electron'

// Set by the e2e harness, so a test run never takes the screen, the Dock or the keyboard from
// whoever is using the machine. Windows stay hidden but keep drawing, which is what lets a test
// still click, type into and screenshot them (Electron's "Page visibility" docs).
const RUNS_IN_BACKGROUND = process.env.TERMINATOR_RUN_IN_BACKGROUND === '1'

export function runsInBackground(): boolean {
  return RUNS_IN_BACKGROUND
}

/** A window's options; in the background it is created hidden and never stops drawing. */
export function windowOptions(
  options: BrowserWindowConstructorOptions
): BrowserWindowConstructorOptions {
  if (!RUNS_IN_BACKGROUND) return options
  return {
    ...options,
    show: false,
    // macOS clamps a window to the screen's work area: on a runner's smaller screen the same
    // test would lay out a narrower window than on a laptop.
    enableLargerThanScreen: true,
    webPreferences: { ...options.webPreferences, backgroundThrottling: false },
  }
}

/** A new window. In the background it is sized again once made: macOS creates a window no
 * larger than the screen, and only a later resize may exceed it. On Linux it is shown without
 * focus: a hidden X11 window makes a frame only when asked, so each screenshot waits about 1s. */
export function newWindow(options: BrowserWindowConstructorOptions): BrowserWindow {
  const win = new BrowserWindow(windowOptions(options))
  const { width, height } = options
  if (RUNS_IN_BACKGROUND && width !== undefined && height !== undefined) win.setSize(width, height)
  if (RUNS_IN_BACKGROUND && process.platform === 'linux') win.showInactive()
  return win
}

/** Shows and focuses a window, unless the app runs in the background. */
export function revealWindow(window: { show: () => void; focus: () => void }): void {
  if (RUNS_IN_BACKGROUND) return
  window.show()
  window.focus()
}

/** Focuses a window without showing it, unless the app runs in the background. */
export function focusWindow(window: { focus: () => void }): void {
  if (!RUNS_IN_BACKGROUND) window.focus()
}

/** Keeps the app out of the Dock and the menu bar, so launching it never makes it the active app. */
export function enterBackgroundMode(platform: NodeJS.Platform = process.platform): void {
  if (RUNS_IN_BACKGROUND && platform === 'darwin') app.setActivationPolicy('accessory')
}
