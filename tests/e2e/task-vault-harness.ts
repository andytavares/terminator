import { expect, type Locator } from '@playwright/test'
import type { AppHandle } from './helpers'
import { invokeChannel, openFromAppBand, type ExtensionView } from './extension-page'

// Shared by the tests/e2e/task-vault-*.spec.ts files: opening the vault, moving
// between its sections, and reading back what an action stored.

export interface StoredTask {
  id: string
  text: string
  status: string
  project: string | null
  area: string | null
  context: string | null
  dueDate: string | null
  blockedReason: string | null
  recurrenceRule: string | null
  todaySince: string | null
  subtasks?: StoredTask[]
}

const VAULT_URL = 'terminator.task-vault/dist/index.html?view=main'

/** The file the vault keeps today's log in, named by the vault's own clock, not the test's. */
export async function todayLogPath(vault: ExtensionView): Promise<string> {
  const result = await invokeChannel<{ filePath: string }>(vault, 'task-vault:vault:get-today')
  return result.filePath
}

/** Opens Task Vault from the app band and waits for its navigation. */
export async function openVault(handle: AppHandle): Promise<ExtensionView> {
  const vault = await openFromAppBand(handle, 'Task Vault', VAULT_URL)
  await expect(vault.locator('.vault-sidebar')).toBeVisible()
  await expect(handle.page.locator('.unified-sidebar')).toHaveClass(/unified-sidebar--hidden/)
  return vault
}

/** Clicks a section in the vault's own sidebar: Today, Inbox, Projects, Areas or History. */
export async function goToSection(vault: ExtensionView, section: string): Promise<void> {
  const item = vault.locator('.vault-sidebar').getByRole('button', { name: section, exact: true })
  await item.click()
  // The section shows in the same render that marks its item, so a caller reads the new section.
  await expect(item).toHaveClass(/vault-sidebar__item--active/)
}

/** Every task the vault holds, whatever its status. */
export async function allTasks(vault: ExtensionView): Promise<StoredTask[]> {
  const result = await invokeChannel<{ tasks: StoredTask[] }>(vault, 'task-vault:vault:query', {})
  return result.tasks
}

/** The stored task with exactly this text, if there is one. */
export async function storedTask(
  vault: ExtensionView,
  text: string
): Promise<StoredTask | undefined> {
  return (await allTasks(vault)).find((task) => task.text === text)
}

/** Today's open log, as the vault stores it. */
export async function todayTasks(vault: ExtensionView): Promise<StoredTask[]> {
  const result = await invokeChannel<{ tasks: StoredTask[] }>(vault, 'task-vault:vault:get-today')
  return result.tasks
}

/** A task row of the open daily log, found by its exact text. */
export function dailyLogTaskRow(vault: ExtensionView, text: string) {
  return vault.locator('.daily-log__task').filter({ has: vault.getByText(text, { exact: true }) })
}

/** Presses an action a row shows on hover or keyboard focus. Focus, not hover: with several apps
 * open at once, Chromium sends each a pointer move to where the real cursor rests whenever a
 * view's layout changes, which ended a hover between Playwright's hover and its click. */
async function pressRowAction(action: Locator): Promise<void> {
  await action.focus()
  await action.click()
}

/** Picks an item from a task row's More menu. */
export async function chooseRowMenuItem(
  vault: ExtensionView,
  text: string,
  item: string
): Promise<void> {
  await pressRowAction(
    dailyLogTaskRow(vault, text).getByRole('button', { name: 'More actions', exact: true })
  )
  await vault.getByRole('menuitem', { name: item }).click()
}
