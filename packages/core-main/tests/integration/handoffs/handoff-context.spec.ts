import { describe, it, expect, beforeEach, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { wrapDb } from '../../../src/db/index'
import { createHandoffStore, type NewHandoff } from '../../../src/handoffs/handoff-store'
import { makeTempDir } from '../../../../test-support/src/temp-dir'
import { eventually } from '../../../../test-support/src/eventually'

let userData: string
vi.mock('electron', () => ({ app: { getPath: () => userData } }))

async function load() {
  vi.resetModules()
  return import('../../../src/handoffs/handoff-context')
}

const mergePr: NewHandoff = {
  title: 'Merge PR 487',
  why: 'The release waits on it',
  steps: [
    {
      action: 'Merge the pull request',
      where: { kind: 'mac-terminal', folder: '/Users/me/repos/terminator' },
      command: 'gh pr merge 487 --squash',
      expect: 'Merged pull request #487',
      ifNot: 'Paste the error into the agent terminal',
    },
  ],
  doneWhen: 'gh pr view 487 says MERGED',
  claudeSessionId: 'session-1',
  terminalId: 'terminal-1',
  projectDir: '/Users/me/repos/terminator',
  workspaceName: 'terminator',
  branch: 'feat/handoffs',
}

let store: ReturnType<typeof createHandoffStore>
let directory: string

beforeEach(async () => {
  userData = makeTempDir('handoff-context-ud-')
  directory = path.join(userData, 'integrations', 'handoff-context')
  store = createHandoffStore(wrapDb(new DatabaseSync(':memory:')))
  await store.init()
})

const files = (): string[] => (fs.existsSync(directory) ? fs.readdirSync(directory).sort() : [])
const markdownOf = (sessionId: string): string =>
  JSON.parse(fs.readFileSync(path.join(directory, `${sessionId}.json`), 'utf8')).markdown

describe('the handoff context writer', () => {
  it('writes the open handoffs already in the store when it starts', async () => {
    await store.create(mergePr)
    const { startHandoffContextWriter } = await load()
    startHandoffContextWriter(store)
    await eventually(() => expect(markdownOf('session-1')).toContain('Merge PR 487'))
  })

  it('writes one file per conversation, each with only its own handoffs', async () => {
    const { startHandoffContextWriter } = await load()
    startHandoffContextWriter(store)
    await store.create(mergePr)
    await store.create({ ...mergePr, title: 'Rotate the key', claudeSessionId: 'session-2' })
    await eventually(() => expect(files()).toEqual(['session-1.json', 'session-2.json']))
    expect(markdownOf('session-2')).toContain('Rotate the key')
    expect(markdownOf('session-2')).not.toContain('Merge PR 487')
  })
})

describe('the handoff context writer, removing files', () => {
  it('deletes a conversation’s file once its last handoff is done', async () => {
    const { startHandoffContextWriter } = await load()
    startHandoffContextWriter(store)
    const created = await store.create(mergePr)
    await eventually(() => expect(files()).toEqual(['session-1.json']))
    await store.setStatus(created.id, 'done', 'operator')
    await eventually(() => expect(files()).toEqual([]))
  })

  it('writes nothing for a handoff that came from no conversation', async () => {
    const { startHandoffContextWriter } = await load()
    startHandoffContextWriter(store)
    await store.create({ ...mergePr, claudeSessionId: null })
    await store.create({ ...mergePr, title: 'Rotate the key', claudeSessionId: 'session-2' })
    await eventually(() => expect(files()).toEqual(['session-2.json']))
  })
})
