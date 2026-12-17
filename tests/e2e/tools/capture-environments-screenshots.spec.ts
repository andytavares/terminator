import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  launchApp,
  closeApp,
  createWorkspace,
  e2eTempDir,
  projectGroup,
  openSettingsSection,
  closeSettingsPanel,
} from '../helpers'
import type { AppHandle } from '../helpers'

// Retakes the guide's environment screenshots. It starts a real VM (Apple container, iron-proxy).
// After `npm run build`: E2E_TOOLS=1 npx playwright test tests/e2e/tools/capture-environments-screenshots.spec.ts

let handle: AppHandle | undefined
const DOCS = 'docs/user-guide/screenshots'

test.afterAll(async () => closeApp(handle))

/** A repository on main whose devcontainer builds alpine with nft and curl, on port 8000. */
function projectWithDevcontainer(): string {
  const folder = e2eTempDir('environment-shots-')
  mkdirSync(join(folder, '.devcontainer'))
  writeFileSync(
    join(folder, '.devcontainer', 'Dockerfile'),
    'FROM alpine:3.22\nRUN apk add --no-cache nftables curl\n'
  )
  writeFileSync(
    join(folder, '.devcontainer', 'devcontainer.json'),
    '{ "build": { "dockerfile": "Dockerfile" }, "forwardPorts": [8000] }\n'
  )
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  git('add', '.')
  git('-c', 'user.name=Demo', '-c', 'user.email=demo@example.com', 'commit', '-q', '-m', 'Start')
  return folder
}

async function showInbox(page: Page): Promise<void> {
  await openSettingsSection(page, 'Interface')
  await page
    .getByRole('region', { name: 'Settings' })
    .getByRole('radiogroup', { name: 'Group work by' })
    .getByRole('radio', { name: 'State' })
    .click()
  await closeSettingsPanel(page)
}

/** Starts the environment, then makes one request the gateway refuses. */
async function startWithOneBlock(page: Page, folder: string): Promise<void> {
  await page.evaluate(async (worktree) => {
    const up = await window.electronAPI.environments.up({ worktree })
    if (!('data' in up)) throw new Error(up.message)
    await window.electronAPI.environments.run({
      worktree,
      command: 'curl -s -m 5 -o /dev/null https://example.com || true',
      timeoutMs: 30_000,
    })
  }, folder)
}

test('environment screenshots', async () => {
  // The sealed app environment has its own HOME, so it can't find ~/.local/bin/iron-proxy.
  const ironProxy = process.env.IRON_PROXY_PATH ?? join(homedir(), '.local', 'bin', 'iron-proxy')
  handle = await launchApp(undefined, { IRON_PROXY_PATH: ironProxy })
  const { page } = handle
  const folder = projectWithDevcontainer()
  await createWorkspace(page, 'storefront', folder)
  await projectGroup(page, 'main').click()

  await openSettingsSection(page, 'Terminal')
  const settings = page.locator('.settings-section', { hasText: 'Turn on environments' })
  await settings.scrollIntoViewIfNeeded()
  // Off by default: the guide's first step is this switch.
  await settings.getByRole('checkbox', { name: 'Turn on environments' }).check()
  await settings.screenshot({ path: join(DOCS, '09b-environments-settings.png') })
  await closeSettingsPanel(page)

  await showInbox(page)
  await startWithOneBlock(page, folder)
  const card = page.getByRole('list', { name: 'Inbox' }).getByRole('listitem', { name: 'main' })
  await expect(card).toContainText('Environment up')
  await expect(card).toContainText('1 blocked')
  await card.screenshot({ path: join(DOCS, '11f-inbox-environment-line.png') })

  await card.locator('.inbox-card__env-state').click()
  const panel = page.getByRole('complementary', { name: 'Environment' })
  await expect(panel).toContainText('example.com')
  await panel.screenshot({ path: join(DOCS, '11g-environment-panel.png') })

  await page.evaluate((worktree) => window.electronAPI.environments.down({ worktree }), folder)
})
