import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  agentRecordFile,
  closeApp,
  createWorkspace,
  e2eTempDir,
  launchApp,
  projectGroup,
} from './helpers'
import type { AppHandle } from './helpers'
import { openHome } from './session-views'

// The stub agent (fixtures/acp-stub-agent.mjs) offers `at:research` and `compact` once a session
// opens, and ends each turn with the reply file's text, so Enter sends instead of queueing.
// A first prompt of "Ask me questions" makes it ask ten questions before it replies.
const REPLY = 'acp-stub: ready for the next prompt'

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
  const folder = e2eTempDir('skills-')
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
  return folder
}

/** Opens an agent tab on the repo's own checkout through Start work, as inbox-sidebar.spec.ts does. */
async function openAgentTab(page: Page, prompt: string): Promise<void> {
  await openHome(page)
  await page.getByRole('button', { name: /^Start work/ }).click()
  const launcher = page.getByRole('dialog', { name: 'Start work' })
  await launcher.getByRole('tab', { name: 'Prompt' }).click()
  await launcher.getByRole('button', { name: 'Change where it runs' }).click()
  await launcher.getByRole('checkbox', { name: 'Use the workspace folder' }).check()
  await launcher.getByLabel('What should it do?').fill(prompt)
  await launcher.getByRole('radio', { name: /in an agent tab$/ }).click()
  await launcher.getByRole('button', { name: /^Start ↵/ }).click()
  await expect(launcher).toBeHidden()
}

interface Recorded {
  kind: string
  text?: string
  answer?: { action: string; content?: Record<string, unknown> }
}

/** Every request the stub agent has recorded, of one kind. */
function recorded(userDataDir: string, kind: string): Recorded[] {
  const file = agentRecordFile(userDataDir)
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Recorded)
    .filter((entry) => entry.kind === kind)
}

/** The text of every prompt the stub agent has received. */
const promptsSent = (userDataDir: string): string[] =>
  recorded(userDataDir, 'prompt').map((entry) => entry.text ?? '')

test('typing / in the agent composer lists the skills, and a picked skill runs with its input', async () => {
  const { page } = handle
  await createWorkspace(page, 'quicknote', gitFolder())
  await projectGroup(page, 'main').click()
  await openAgentTab(page, 'Say hello')
  await expect(page.getByText(REPLY)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden()

  const field = page.getByRole('combobox', { name: 'Message the agent' })
  await field.click()
  await expect(field).toBeFocused()
  await field.pressSequentially('/at')
  const menu = page.getByRole('listbox', { name: 'Skills and commands' })
  await expect(menu.getByRole('option', { name: /^\/at:research/ })).toBeVisible()

  await field.press('Tab')
  await expect(field).toHaveValue('/at:research ')
  await expect(menu).toBeHidden()

  await field.pressSequentially('docs/brief.md')
  await field.press('Enter')
  await expect
    .poll(() => promptsSent(handle.userDataDir))
    .toContainEqual(expect.stringMatching(/^\/at:research docs\/brief\.md/))
})

test('the last of many questions can be scrolled to and answered', async () => {
  const { page } = handle
  await createWorkspace(page, 'quicknote', gitFolder())
  await projectGroup(page, 'main').click()
  await openAgentTab(page, 'Ask me questions')

  const first = page.getByRole('button', { name: 'Redis' }).first()
  await expect(page.getByRole('button', { name: 'Redis' })).toHaveCount(10)
  const submit = page.getByRole('button', { name: 'Submit' })
  await expect(submit).not.toBeInViewport()
  // A person scrolls with the wheel; scrollIntoView would also move a box that hides its overflow.
  await first.hover()
  await page.mouse.wheel(0, 5000)
  await expect(submit).toBeInViewport()
  await page.getByRole('button', { name: 'Redis' }).last().click()
  await submit.click()

  await expect
    .poll(() => recorded(handle.userDataDir, 'questions').map((entry) => entry.answer))
    .toEqual([{ action: 'accept', content: expect.objectContaining({ question_9: 'Redis' }) }])
})
