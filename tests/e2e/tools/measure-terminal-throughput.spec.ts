import { test, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  launchApp,
  closeApp,
  createWorkspace,
  addAndSelectProject,
  type AppHandle,
  e2eTempDir,
} from '../helpers'
import { runInVisibleTerminal } from '../session-views'

// How long a terminal takes to show a flood of output, plain and with a choice prompt on screen
// when the flood starts, and what the app's processes hold afterwards. Run deliberately, after
// `npm run build`: E2E_TOOLS=1 npx playwright test tests/e2e/tools/measure-terminal-throughput.spec.ts

const LINES = 300_000
const RUNS = 3
// The shape session-controller reads as a choice prompt; held while output streams after it.
const PROMPT =
  "printf ' Do you want to create a.txt?\\n \\342\\235\\257 1. Yes\\n   2. No\\n Esc to cancel\\n'"

let handle: AppHandle | undefined
test.afterAll(async () => closeApp(handle))

/** Resolves once a row on the visible terminal holds `marker`. */
function shown(page: Page, marker: string): Promise<unknown> {
  return page.waitForFunction(
    (expected) => window.terminatorE2E!.terminalRows().some((row) => row.includes(expected)),
    marker,
    { polling: 'raf' }
  )
}

/** Milliseconds from pressing Enter on the flood to its last line on screen. */
async function floodMs(page: Page, run: string, withPrompt: boolean): Promise<number> {
  if (withPrompt) {
    await runInVisibleTerminal(page, `clear; ${PROMPT}`)
    // The session holds the prompt, so the flood starts with it shown.
    await page.waitForFunction(() =>
      window.terminatorE2E!.choicePromptQuestions().includes('Do you want to create a.txt?')
    )
  }
  const started = Date.now()
  // Split quotes, so the typed command never contains the marker the output prints.
  await runInVisibleTerminal(page, `seq 1 ${LINES}; echo "EN""D-${run}"`)
  await shown(page, `END-${run}`)
  return Date.now() - started
}

/** Resident memory per process type, in MB, as Electron reports it. */
async function memoryByProcess(app: AppHandle['app']): Promise<Record<string, number>> {
  return app.evaluate(({ app: electronApp }) => {
    const totals: Record<string, number> = {}
    for (const metric of electronApp.getAppMetrics())
      totals[metric.type] =
        (totals[metric.type] ?? 0) + Math.round(metric.memory.workingSetSize / 1024)
    return totals
  })
}

test('measure terminal throughput, plain and with a prompt shown', async () => {
  handle = await launchApp()
  const { page } = handle
  await createWorkspace(page, 'flood', e2eTempDir('flood-'))
  await addAndSelectProject(page, 'flood', 'flood-branch')
  const plain: number[] = []
  const withPrompt: number[] = []
  for (let i = 0; i < RUNS; i++) plain.push(await floodMs(page, `p${i}`, false))
  for (let i = 0; i < RUNS; i++) withPrompt.push(await floodMs(page, `q${i}`, true))
  const result = { lines: LINES, plain, withPrompt, memoryMB: await memoryByProcess(handle.app) }
  console.log(JSON.stringify(result))
  writeFileSync(join(tmpdir(), 'terminator-throughput.json'), JSON.stringify(result, null, 2))
})
