import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { prepareNewCheckouts } from '../../src/line/lane-commands.js'
import { runtime } from '../../src/runtime/runtime-state.js'
import { fakeRunner } from '../helpers/foundry-host.js'
import { makeTempDir } from '../../../../packages/test-support/src/temp-dir'

// A new checkout with a `.devcontainer/devcontainer.json` gets its environment before its
// prepare command runs; the runner then sends that command into it.

const runner = fakeRunner()
let checkoutPath: string
let steps: string[]
let answers: Record<string, unknown>
let recorded: Array<{ action: string; reason: string }>

const checkoutOf = () => ({
  repo: 'web',
  origin: '/repo',
  path: checkoutPath,
  branch: 'wo-1',
  created: true,
  share: [],
})

const apiOf = () => ({
  workspace: { list: () => [] },
  ipc: {
    invokeChannel: async (channel: string) => {
      steps.push(channel)
      return answers[channel]
    },
  },
})

function context() {
  return {
    api: apiOf(),
    order: {
      id: 'WO-1',
      source: { tracker: null, key: null },
      context: { environment: { prepare: 'npm ci' } },
    },
    exec: async () => ({ exitCode: 1, stdout: '', stderr: '' }),
    root: '/data',
    featureDir: path.join(checkoutPath, 'feature'),
    checkouts: new Map([[1, checkoutOf()]]),
    prepareFailed: new Set<number>(),
  } as never
}

const record = async (action: string, _subject: string, reason: string) => {
  recorded.push({ action, reason })
}

function writeSpec(): void {
  fs.mkdirSync(path.join(checkoutPath, '.devcontainer'))
  fs.writeFileSync(path.join(checkoutPath, '.devcontainer', 'devcontainer.json'), '{}')
}

beforeEach(() => {
  checkoutPath = makeTempDir('lane-commands-')
  steps = []
  recorded = []
  answers = {
    'environments:availability': { data: { ok: true } },
    'environments:up': { data: { state: 'up', reason: null } },
  }
  runtime.supervisedRunner = runner as never
  runner.runCommand.mockReset()
  runner.runCommand.mockImplementation(async () => {
    steps.push('prepare')
    return 0
  })
})

afterEach(() => fs.rmSync(checkoutPath, { recursive: true, force: true }))

describe('preparing a new checkout', () => {
  it('prepares on the host, asking the core nothing, when there is no spec', async () => {
    await prepareNewCheckouts(context(), record)
    expect(steps).toEqual(['prepare'])
    expect(recorded[0].action).toBe('checkout.prepared')
  })

  it('brings the environment up before it prepares', async () => {
    writeSpec()
    await prepareNewCheckouts(context(), record)
    expect(steps).toEqual(['environments:availability', 'environments:up', 'prepare'])
    expect(recorded[0].action).toBe('checkout.prepared')
  })

  it('prepares on the host and says why when the environment fails', async () => {
    writeSpec()
    answers['environments:up'] = { data: { state: 'failed', reason: 'image pull failed' } }
    await prepareNewCheckouts(context(), record)
    expect(steps.at(-1)).toBe('prepare')
    expect(recorded[0]).toEqual({
      action: 'checkout.environment-failed',
      reason: 'image pull failed; preparing on the host',
    })
  })
})
