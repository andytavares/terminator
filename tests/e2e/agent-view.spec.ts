import { test, expect, chromium, type Browser, type Page } from '@playwright/test'
import { build } from 'esbuild'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { extensionBaseCss } from './extension-base-css'

// The real AgentView and its stylesheet in plain Chromium (no Electron, no agent process): only a
// rendered document shows what the wheel reaches, and real key presses drive the `/` menu.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

let browser: Browser
let page: Page
let html: string
let js: string

test.beforeAll(async () => {
  const out = await build({
    entryPoints: [join(ROOT, 'tests/e2e/agent-view.entry.tsx')],
    bundle: true,
    write: false,
    outdir: 'out',
    format: 'iife',
    jsx: 'automatic',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.wasm': 'empty', '.svg': 'empty' },
    logLevel: 'silent',
  })
  js = out.outputFiles.find((f) => f.path.endsWith('.js'))?.text ?? ''
  const css = out.outputFiles.find((f) => f.path.endsWith('.css'))?.text ?? ''
  html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>agent view</title>' +
    `<style>${extensionBaseCss(ROOT)}</style><style>${css}</style>` +
    '<style>body { margin: 0 } #app { display: flex; height: 100vh }</style>' +
    '</head><body><div id="app"></div></body></html>'
  browser = await chromium.launch()
})

test.afterAll(async () => {
  await browser?.close()
})

// A page of its own for each test: the first scrolls the view and leaves sent answers behind.
test.beforeEach(async () => {
  page = await browser.newPage({ viewport: { width: 1280, height: 860 } })
  await page.setContent(html)
  await page.addScriptTag({ content: js })
})

test.afterEach(async () => {
  await page?.close()
})

/** A fresh agent tab, in its own session, after the agent sent what `scenario` names. */
async function openView(
  scenario:
    'questions' | 'commands' | 'skills' | 'reply' | 'settings' | 'long' | 'queued' | 'running'
): Promise<void> {
  await page.evaluate((name) => window.__MOUNT__(name), scenario)
}

const sentToMain = () => page.evaluate(() => window.__SENT__)

test('the wheel reaches the last of many questions, and Send answers sends its answer', async () => {
  await openView('questions')
  const redis = page.getByRole('radio', { name: 'Redis' })
  const submit = page.getByRole('button', { name: /^Send answers/ })
  await expect(redis).toHaveCount(10)
  // Attached first: `not.toBeInViewport` also passes for a button that is not drawn yet.
  await expect(submit).toBeAttached()
  await expect(submit).not.toBeInViewport()
  await expect(page.getByLabel('Message the agent')).toBeInViewport()

  // A person scrolls with the wheel; scrollIntoView would also move a box that hides its overflow.
  await redis.first().hover()
  await page.mouse.wheel(0, 5000)
  await expect(submit).toBeInViewport()
  await expect(page.getByLabel('Message the agent')).toBeInViewport()

  await redis.last().click()
  await submit.click()
  await expect
    .poll(sentToMain)
    .toEqual([
      { sessionId: 'agent-questions', requestId: 'questions-1', content: { question_9: 'Redis' } },
    ])
})

test('typing / lists the skills, and a picked skill is sent with its input', async () => {
  await openView('commands')
  const field = page.getByRole('combobox', { name: 'Message the agent' })
  await field.click()
  await expect(field).toBeFocused()
  await field.pressSequentially('/at')
  const menu = page.getByRole('listbox', { name: 'Skills and commands' })
  await expect(menu.getByRole('option')).toHaveText([/^\/at:research/])

  await field.press('Tab')
  await expect(field).toHaveValue('/at:research ')
  await expect(menu).toBeHidden()
  await expect(page.getByText('/at:research brief or path')).toBeVisible()
  await expect(field).toBeFocused()
  await field.pressSequentially('docs/brief.md')
  await field.press('Enter')
  await expect
    .poll(sentToMain)
    .toEqual([{ sessionId: 'agent-commands', text: '/at:research docs/brief.md' }])
})

test('copy takes the selected reply text after the next tool call starts', async () => {
  await openView('reply')
  const answer = page.getByText('Looking.')
  await answer.selectText()
  await expect(page.getByRole('button', { name: 'Cite' })).toBeVisible()
  // The agent is still working: an update arrives while the text is selected.
  await page.evaluate(() =>
    window.__PUSH__({
      sessionUpdate: 'tool_call',
      toolCallId: 'read-1',
      title: 'Read',
      kind: 'read',
      status: 'in_progress',
      rawInput: { file_path: '/r/queue.ts' },
    })
  )
  await expect(page.getByRole('group', { name: /^1 step/ })).toBeAttached()
  // The app's Edit menu Copy runs the browser's copy command, as this does.
  const copied = await page.evaluate(() => {
    let text: string | null = null
    const read = (e: ClipboardEvent): void => {
      text = document.getSelection()?.toString() ?? null
      e.preventDefault()
    }
    document.addEventListener('copy', read, { once: true })
    const ran = document.execCommand('copy')
    return { ran, text }
  })
  expect(copied).toEqual({ ran: true, text: 'Looking.' })
})

const answer = (text: string) => ({
  sessionUpdate: 'agent_message_chunk',
  content: { type: 'text', text },
})
const push = (text: string) => page.evaluate((update) => window.__PUSH__(update), answer(text))
/** Where a line of the transcript is drawn: it moves only when the log scrolls. */
const drawnAt = async (text: string): Promise<number> =>
  (await page.getByText(text, { exact: false }).first().boundingBox())?.y ?? Number.NaN

test('the log keeps to the latest, stays where the wheel leaves it, and Jump to latest returns', async () => {
  await openView('long')
  const log = page.getByRole('log', { name: 'Agent transcript' })
  const jump = page.getByRole('button', { name: 'Jump to latest' })
  await expect(log.getByText('Answer 29.')).toBeInViewport()
  await push(' More of the last answer.')
  await expect(log.getByText('More of the last answer.')).toBeInViewport()
  await expect(jump).toBeHidden()

  await log.hover()
  const before = await drawnAt('Answer 29.')
  await page.mouse.wheel(0, -100)
  await expect(jump).toBeVisible()
  await expect.poll(() => drawnAt('Answer 29.')).toBe(before + 100)
  await push(' Still more.')
  await expect(log.getByText('Still more.')).toBeAttached()
  expect(await drawnAt('Answer 29.')).toBe(before + 100)

  await page.mouse.wheel(0, 100)
  await expect(jump).toBeHidden()
  await page.mouse.wheel(0, -2000)
  await jump.click()
  await expect(log.getByText('Still more.')).toBeInViewport()
  await expect(jump).toBeHidden()
})

test('a long running turn says so at both ends of its transcript', async () => {
  await openView('running')
  const log = page.getByRole('log', { name: 'Agent transcript' })
  const bar = page.getByRole('group', { name: 'Agent status' })
  await expect(log.getByText('Note 29.')).toBeInViewport()
  await expect(bar).toBeInViewport({ ratio: 1 })
  await expect(bar).toContainText('Runningnpm run build')
  await expect(bar).toContainText('31 steps')

  await log.hover()
  await page.mouse.wheel(0, -50_000)
  await expect(log.getByText('Fix the failing build')).toBeInViewport()
  await expect(bar).toBeInViewport({ ratio: 1 })
})

/** Whether the marks layer has the box's scroll size and position, read in one frame. */
const marksMatchBox = () =>
  page.evaluate(() => {
    const scroll = (selector: string) => {
      const el = document.querySelector(selector)!
      return `${el.scrollHeight}/${el.scrollTop}`
    }
    return scroll('.agent-composer__marks') === scroll('.agent-composer__input')
  })

test('the marks under the draft wrap and scroll with the box', async () => {
  await openView('commands')
  const box = page.getByLabel('Message the agent')
  const longLine = 'Explain why `useShownInMain` marks no card while a workspace tab is open. '
  await box.fill(`/at:research ${longLine.repeat(4)}\n\`\`\`ts\nconst tabs = useTabs()\n\`\`\`\n`)
  await expect(page.locator('.agent-composer__mark--skill')).toHaveText('/at:research')
  await expect.poll(marksMatchBox).toBe(true)

  await box.hover()
  await page.mouse.wheel(0, 1000)
  await expect.poll(() => box.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expect.poll(marksMatchBox).toBe(true)
})

test('a long queued message stays inside the composer and keeps its buttons in view', async () => {
  await openView('queued')
  const queued = page.getByRole('list', { name: 'Sends after this turn' }).getByRole('listitem')
  await expect(queued).toBeVisible()
  const [row, field] = await Promise.all([
    queued.boundingBox(),
    page.locator('.agent-composer__field').boundingBox(),
  ])
  expect((row?.x ?? 0) + (row?.width ?? 0)).toBeLessThanOrEqual(
    (field?.x ?? 0) + (field?.width ?? 0)
  )
  await expect(queued.getByRole('button', { name: /^Remove / })).toBeInViewport()
})

test('a dropped JSON file shows as a chip and goes with the message as context', async () => {
  await openView('reply')
  await page.evaluate(() => {
    const transfer = new DataTransfer()
    const json = '{ "name": "terminator" }'
    transfer.items.add(new File([json], 'package.json', { type: 'application/json' }))
    const box = document.querySelector('[aria-label="Message the agent"]')
    box?.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true }))
  })
  await expect(page.getByRole('button', { name: 'Remove package.json' })).toBeVisible()
  await page.getByRole('button', { name: 'Send' }).click()
  await expect
    .poll(async () => ((await sentToMain()) as { text: string }[]).map((s) => s.text).join())
    .toContain('<file name="package.json" type="application/json" size="24">')
  const [message] = (await sentToMain()) as { text: string }[]
  expect(message.text).toContain('{ &quot;name&quot;: &quot;terminator&quot; }')
})

test('a prompt and a reply draw their Markdown, and the prompt keeps its line breaks', async () => {
  await openView('reply')
  await page.evaluate(() => {
    window.__PUSH__({
      sessionUpdate: 'user_message_chunk',
      content: { type: 'text', text: '## Fix the test\nline one\nline two' },
    })
    window.__PUSH__({
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: 'Done.\n\n```ts\nconst a = 1\n```' },
    })
  })
  const log = page.getByRole('log')
  await expect(log.getByRole('heading', { name: 'Fix the test' })).toBeVisible()
  // innerText follows the drawn layout, so it holds the newline only when the bubble shows it.
  await expect.poll(() => log.getByText('line one').innerText()).toBe('line one\nline two')
  await expect(log.getByRole('button', { name: 'Copy code' })).toBeVisible()
  await expect(log.getByText('const', { exact: true })).toHaveClass('hljs-keyword')
})

test('a new chat with long skills keeps the message box on screen and scrolls its greeting', async () => {
  await page.setViewportSize({ width: 1034, height: 713 })
  await openView('skills')
  const greeting = page.locator('.chat-greeting')
  const box = page.getByLabel('Message the agent')
  await expect(page.getByRole('heading', { name: 'What do you want to work on?' })).toBeVisible()
  await expect(box).toBeInViewport({ ratio: 1 })
  await expect.poll(() => greeting.evaluate((g) => g.scrollWidth - g.clientWidth)).toBe(0)

  await page.setViewportSize({ width: 800, height: 468 })
  await expect(box).toBeInViewport({ ratio: 1 })
  await page.getByRole('heading', { name: 'What do you want to work on?' }).hover()
  await page.mouse.wheel(0, 2000)
  await expect.poll(() => greeting.evaluate((g) => g.scrollTop)).toBeGreaterThan(0)
  await expect(box).toBeInViewport({ ratio: 1 })
})

test('in the narrowest window each agent setting keeps one line and clears the send button', async () => {
  await page.setViewportSize({ width: 360, height: 700 })
  await openView('settings')
  const effort = page.getByRole('button', { name: 'Effort: Medium' })
  const model = page.getByRole('button', { name: 'Model: Default (recommended)' })
  await expect(effort).toBeVisible()
  const [effortBox, modelBox, sendBox] = await Promise.all([
    effort.boundingBox(),
    model.boundingBox(),
    page.getByRole('button', { name: 'Send' }).boundingBox(),
  ])
  expect(modelBox!.height).toBe(effortBox!.height)
  expect(
    Math.max(effortBox!.x + effortBox!.width, modelBox!.x + modelBox!.width)
  ).toBeLessThanOrEqual(sendBox!.x)
})

test('a settings menu with room on neither side of its button stays inside the window', async () => {
  await page.setViewportSize({ width: 900, height: 250 })
  await openView('settings')
  await page.getByRole('button', { name: 'Effort: Medium' }).click()
  const options = page.getByRole('menu', { name: 'Effort' }).getByRole('menuitem')
  await expect(options).toHaveText(['Medium', 'Default', 'Low', 'High', 'Xhigh', 'Max'])
  await expect(options.first()).toBeInViewport({ ratio: 1 })
  await expect(options.last()).toBeInViewport({ ratio: 1 })
})
