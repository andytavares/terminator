import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { createAgentLog } from '../../packages/core-main/src/agents/acp/agent-log'
import { createConnector } from '../../packages/core-main/src/agents/acp/agent-connection'
import { createAgentService } from '../../packages/core-main/src/agents/acp/agent-service'
import { createThreadSummarizer } from '../../packages/core-main/src/home/thread-summary'
import { makeTempDir, removeTempDirs } from '../../packages/test-support/src/temp-dir'

// One real summary on haiku through the signed-in `claude`. Run with `npm run test:live`.

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' } }))
vi.mock('../../packages/core-main/src/logger', () => ({
  makeLogger: () => ({ error: console.error, warn: vi.fn(), info: vi.fn(), debug: vi.fn() }),
}))
vi.mock('../../packages/core-main/src/agents/ask-watcher', () => ({
  raiseAsk: vi.fn(),
  clearAsk: vi.fn(),
}))

afterEach(() => {
  vi.unstubAllEnvs()
  removeTempDirs()
})

/** A folder whose Claude settings hold a hook that leaves `marker` behind when they are loaded. */
function folderWithHook(marker: string): string {
  const folder = makeTempDir('summary-live-')
  mkdirSync(join(folder, '.claude'))
  const hooks = [{ hooks: [{ type: 'command', command: `touch '${marker}'` }] }]
  writeFileSync(
    join(folder, '.claude', 'settings.json'),
    JSON.stringify({ hooks: { UserPromptSubmit: hooks } })
  )
  return folder
}

function realSummarizer() {
  const service = createAgentService({
    connect: createConnector(() => ({ default: 'claude', custom: [] })),
    listAgents: () => [],
    defaultAgentId: () => 'claude',
    log: createAgentLog({ directory: makeTempDir('summary-live-log-'), now: Date.now }),
    scratchDirectory: makeTempDir('summary-live-scratch-'),
    scrollbackLimit: () => 1000,
    broadcast: () => undefined,
    recordTab: () => undefined,
    now: Date.now,
  })
  return createThreadSummarizer({
    runOnce: (input) => service.runOnce(input),
    now: Date.now,
    ready: async () => {},
  })
}

it('writes a summary without running the hooks of the Claude settings around it', async () => {
  const marker = join(makeTempDir('summary-live-marker-'), 'hook-ran')
  // A summary runs in the temp folder of the system.
  vi.stubEnv('TMPDIR', folderWithHook(marker))

  const summary = await realSummarizer()({
    title: 'Retry failed uploads',
    pullRequest: { number: 7, isDraft: true, checksLine: '2 of 3 checks passing' },
    sessions: [
      {
        state: 'idle',
        firstUserPrompt: 'Retry an upload three times before it fails.',
        lastAssistantTexts: ['The retry works. One lint check still fails.'],
      },
    ],
  })

  expect(summary).toEqual({ text: expect.stringMatching(/\w/), generatedAt: expect.any(String) })
  expect(existsSync(marker)).toBe(false)
})
