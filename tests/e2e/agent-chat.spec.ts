import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { agentRecordFile, closeApp, createWorkspace, e2eTempDir, launchApp } from './helpers'
import type { AppHandle } from './helpers'

// The stub agent (fixtures/acp-stub-agent.mjs) ends each turn with the reply file's text. It names
// no branch, so a chat's branch is the `prompt/...` name made from its first message.
const REPLY = 'acp-stub: ready for the next prompt'
const GREETING = 'What do you want to work on?'

let handle: AppHandle

test.beforeEach(async () => {
  const replyFile = join(e2eTempDir('agent-reply-'), 'reply.txt')
  writeFileSync(replyFile, REPLY)
  handle = await launchApp(undefined, { E2E_AGENT_REPLY: replyFile })
})

test.afterEach(async () => {
  await closeApp(handle)
})

/** A repository with one commit on main. */
function gitFolder(): string {
  const folder = e2eTempDir('chat-repo-')
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  git(
    '-c',
    'user.name=Demo',
    '-c',
    'user.email=demo@example.com',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'Start'
  )
  return realpathSync(folder)
}

/** The text of every prompt the stub agent has received. */
function promptsSent(userDataDir: string): string[] {
  const file = agentRecordFile(userDataDir)
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { kind: string; text?: string })
    .filter((entry) => entry.kind === 'prompt')
    .map((entry) => entry.text ?? '')
}

/** The folders `git worktree list` reports for the repo, its own checkout left out. */
function worktreesOf(repo: string): string[] {
  const listed = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: repo })
  return listed
    .toString()
    .split('\n')
    .filter((line) => line.startsWith('worktree ') && !line.endsWith(repo))
    .map((line) => line.slice('worktree '.length))
}

async function sendMessage(page: Page, text: string): Promise<void> {
  const field = page.getByRole('combobox', { name: 'Message the agent' })
  await field.click()
  await expect(field).toBeFocused()
  await field.fill(text)
  await field.press('Enter')
}

test('Cmd+Option+N opens a chat under Scratch, and its first message gets a reply there', async () => {
  const { page } = handle
  await page.keyboard.press('ControlOrMeta+Alt+KeyN')
  await expect(page.getByRole('heading', { name: GREETING })).toBeVisible()
  await expect(page.getByText('No folder', { exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Scratch' })).toContainText('Chat')

  await sendMessage(page, 'Hello')
  await expect(page.getByText(REPLY)).toBeVisible()
  await expect(page.getByRole('heading', { name: GREETING })).toBeHidden()
  await expect.poll(() => promptsSent(handle.userDataDir)).toEqual(['Hello'])
})

test('a chat whose first message is only a link is named without the link itself', async () => {
  const { page } = handle
  await page.keyboard.press('ControlOrMeta+Alt+KeyN')
  await expect(page.getByRole('heading', { name: GREETING })).toBeVisible()

  await sendMessage(page, 'http://127.0.0.1:9/notes/rate-limits')
  const scratch = page.getByRole('group', { name: 'Scratch' })
  await expect(scratch).toContainText('127.0.0.1')
  await expect(scratch).not.toContainText('http')
})

test('the greeting of a new chat sits in the same centred column as the composer', async () => {
  const { page } = handle
  await page.keyboard.press('ControlOrMeta+Alt+KeyN')
  await expect(page.getByRole('heading', { name: GREETING })).toBeVisible()
  const [greeting, composer] = await Promise.all([
    page.locator('.chat-greeting').boundingBox(),
    page.locator('.agent-composer').boundingBox(),
  ])
  expect(greeting?.x).toBeCloseTo(composer?.x ?? Number.NaN, 0)
  expect(greeting?.width).toBeCloseTo(composer?.width ?? Number.NaN, 0)
})

test('a chat with a workspace in New worktree mode starts its first message in a new worktree', async () => {
  const { page } = handle
  const repo = gitFolder()
  await createWorkspace(page, 'quicknote', repo)
  await page.keyboard.press('ControlOrMeta+Alt+KeyN')
  await page.getByRole('button', { name: 'Add workspace or folder' }).click()
  const workspaceChoice = page.getByRole('checkbox', { name: 'quicknote' })
  await workspaceChoice.click()
  await expect(page.getByRole('radio', { name: 'New worktree' })).toBeChecked()
  await expect(workspaceChoice).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Remove quicknote' })).toBeVisible()

  await sendMessage(page, 'Add rate limits')
  await expect(page.getByText(REPLY)).toBeVisible()
  await expect.poll(() => worktreesOf(repo)).toHaveLength(1)
  const [worktree] = worktreesOf(repo)
  expect(worktree.startsWith(join(repo, '.worktrees', 'prompt'))).toBe(true)
  await expect.poll(() => existsSync(worktree)).toBe(true)
  await expect(page.getByRole('heading', { name: GREETING })).toBeHidden()
})

/** Each time the stub agent started or loaded a session, in order. */
function sessionsOpened(userDataDir: string) {
  return readFileSync(agentRecordFile(userDataDir), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map(
      (line) =>
        JSON.parse(line) as {
          kind: string
          sessionId: string
          additionalDirectories?: string[]
          resumed?: boolean
        }
    )
    .filter((entry) => entry.kind === 'session')
}

test('a workspace added after the first message reaches the same conversation', async () => {
  const { page } = handle
  const repo = gitFolder()
  await createWorkspace(page, 'quicknote', repo)
  await page.keyboard.press('ControlOrMeta+Alt+KeyN')
  await sendMessage(page, 'Hello')
  await expect(page.getByText(REPLY)).toBeVisible()
  const [first] = sessionsOpened(handle.userDataDir)

  await page.getByRole('button', { name: 'Add workspace or folder' }).click()
  await page.getByRole('radio', { name: 'Current checkout' }).click()
  await page.getByRole('checkbox', { name: 'quicknote' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByText(/quicknote added\. The agent keeps this conversation/)).toBeVisible()
  await expect(page.getByRole('button', { name: /^Remove quicknote/ })).toBeVisible()
  expect(sessionsOpened(handle.userDataDir).at(-1)).toMatchObject({
    sessionId: first.sessionId,
    additionalDirectories: [repo],
    resumed: true,
  })

  await sendMessage(page, 'Now look in quicknote')
  await expect(page.getByText(REPLY)).toHaveCount(2)
  await expect
    .poll(() => promptsSent(handle.userDataDir))
    .toEqual(['Hello', 'Now look in quicknote'])
})
