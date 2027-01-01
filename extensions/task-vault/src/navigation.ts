import type { ExtensionAPI, ExtensionDB } from '@terminator/extension-sdk'
import { placeOfArea, placeOfProject, placeOfTask, placeOnDay } from './vault/locate'
import type { VaultPlace } from './vault/types'

/** What `openInVault` takes the operator to. With none of these it opens the vault as it was. */
export interface VaultTarget {
  /** A day in the daily log, `YYYY-MM-DD`. Left out, a task opens wherever it is now. */
  date?: string
  taskId?: string
  /** An area's or a project's name. */
  area?: string
  project?: string
}

/** Where the vault's own UI lives, as the host's tab registry names it. */
const GLOBAL_TAB_ID = 'terminator.task-vault'

/**
 * Held for a view that does not exist yet.
 *
 * The vault renders in a `WebContentsView` created when its tab is first
 * activated. Navigating from outside it — a notification, the calendar — is
 * therefore routinely a broadcast to nobody: the view is built milliseconds
 * later and never hears it. It reads this on mount instead.
 */
let pending: VaultPlace | null = null

async function placeOf(db: ExtensionDB, target: VaultTarget): Promise<VaultPlace | null> {
  if (target.date !== undefined) return placeOnDay(db, target.date, target.taskId)
  if (target.taskId !== undefined) return placeOfTask(db, target.taskId)
  if (target.area !== undefined) return placeOfArea(db, target.area)
  if (target.project !== undefined) return placeOfProject(db, target.project)
  return null
}

/**
 * Brings the window forward, opens the vault, and says where to go.
 *
 * In that order, and all three. Focusing without activating the tab lands on
 * whatever was last on screen. Activating without saying where leaves you
 * looking at today, not at the task the notification was about.
 */
export async function openInVault(api: ExtensionAPI, target: VaultTarget = {}): Promise<void> {
  api.window.raise()
  api.window.focusSelf()
  api.window.broadcast('extension:activate-global-tab', GLOBAL_TAB_ID)
  const place = await placeOf(api.db, target)
  if (!place) return
  pending = place
  api.window.broadcast('task-vault:navigate', place)
}

/**
 * The place a view that has just mounted should honour, once.
 *
 * Cleared on read: a navigation replayed on every later mount would drag you
 * back to a task you finished with an hour ago.
 */
export function popPendingNavigation(): VaultPlace | null {
  const place = pending
  pending = null
  return place
}
