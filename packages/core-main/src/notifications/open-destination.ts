import { BrowserWindow } from 'electron'
import type { AlertDestination } from '../../../core-shared/src/schemas/alert-destination.schema'
import { revealWindow } from '../background-mode'
import { sendToWindow } from '../safe-send'

/** Shows, restores and focuses every window, unless the app runs in the background. */
export function raiseAllWindows(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue
    if (win.isMinimized()) win.restore()
    revealWindow(win)
  }
}

/** The onClick of a notification about `destination`. Every window is told, as for
 * `terminal:navigate-to-session`; a window without the app's screens does not listen. */
export function openDestination(destination: AlertDestination): () => void {
  return () => {
    raiseAllWindows()
    for (const win of BrowserWindow.getAllWindows()) {
      sendToWindow(win, 'notifications:open-destination', destination)
    }
  }
}
