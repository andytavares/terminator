import { describe, it, expect, beforeEach } from 'vitest'
import { handoffTools } from '../../../src/mcp/handoff-tools'
import type { HandoffStore, NewHandoff } from '../../../src/handoffs/handoff-store'
import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'

const PROJECT = '/Users/me/repos/terminator'
const caller = { sessionId: 'session-1', claudePid: 1, projectDir: PROJECT, terminalId: 'term-1' }
const otherCaller = { ...caller, sessionId: 'session-2', terminalId: 'term-2' }

const mergePr = {
  title: 'Merge PR 487',
  why: 'The release waits on it',
  steps: [
    {
      action: 'Merge the pull request',
      where: { kind: 'mac-terminal', folder: PROJECT },
      command: 'gh pr merge 487 --squash',
      expect: 'Merged pull request #487',
      ifNot: 'Paste the error into the agent terminal',
    },
  ],
  doneWhen: 'gh pr view 487 says MERGED',
}

/** The store's behaviour in memory: unit tests open no database. */
function memoryStore(): HandoffStore {
  const rows = new Map<string, Handoff>()
  return {
    init: async () => {},
    list: async () => [...rows.values()],
    get: async (id) => rows.get(id) ?? null,
    async create(fields: NewHandoff) {
      const handoff: Handoff = {
        ...fields,
        id: `handoff-${rows.size + 1}`,
        createdAt: '2026-12-12T10:00:00.000Z',
        status: 'open',
        doneAt: null,
        doneBy: null,
        ticked: [],
      }
      rows.set(handoff.id, handoff)
      return handoff
    },
    async setStatus(id, status, doneBy) {
      const current = rows.get(id)
      if (current === undefined) return null
      const changed = { ...current, status, doneBy, doneAt: status === 'done' ? 'now' : null }
      rows.set(id, changed)
      return changed
    },
    setTicked: async (id) => rows.get(id) ?? null,
    onChanged: () => {},
  }
}

let store: HandoffStore
let announced: Handoff[]

beforeEach(() => {
  store = memoryStore()
  announced = []
})

const tool = (name: string) =>
  handoffTools({
    store,
    placeOf: () => ({ workspaceName: 'terminator', branch: 'feat/handoffs' }),
    announce: (handoff) => void announced.push(handoff),
  })
    .tools()
    .find((each) => each.name === name)!

describe('create_handoff', () => {
  it('stores the handoff with the caller and its place, and answers only its id', async () => {
    const answer = await tool('create_handoff').call(mergePr, caller)
    expect(answer).toEqual({ id: 'handoff-1' })
    expect(await store.get('handoff-1')).toMatchObject({
      title: 'Merge PR 487',
      claudeSessionId: 'session-1',
      terminalId: 'term-1',
      projectDir: PROJECT,
      workspaceName: 'terminator',
      branch: 'feat/handoffs',
      status: 'open',
    })
  })

  it('announces the new handoff once', async () => {
    await tool('create_handoff').call(mergePr, caller)
    expect(announced.map((each) => each.id)).toEqual(['handoff-1'])
  })

  it('refuses a command step with no folder, names the field, and stores nothing', async () => {
    const step = { ...mergePr.steps[0], where: { kind: 'mac-terminal' } }
    await expect(
      tool('create_handoff').call({ ...mergePr, steps: [step] }, caller)
    ).rejects.toThrow('steps[0].where.folder: give the absolute folder the command runs in')
    expect(await store.list()).toEqual([])
  })

  it('warns in its description that a handoff is plain text, so no secrets', () => {
    expect(tool('create_handoff').description).toMatch(/never put a secret/i)
  })
})

describe('list_handoffs', () => {
  it("lists only the caller's session's handoffs by default", async () => {
    await tool('create_handoff').call(mergePr, caller)
    await tool('create_handoff').call({ ...mergePr, title: 'Install Xcode' }, otherCaller)
    const listed = (await tool('list_handoffs').call({}, caller)) as Handoff[]
    expect(listed.map((each) => each.title)).toEqual(['Merge PR 487'])
  })

  it('lists every session for a caller with no session, as termctl is', async () => {
    await tool('create_handoff').call(mergePr, caller)
    await tool('create_handoff').call({ ...mergePr, title: 'Install Xcode' }, otherCaller)
    const shell = { ...caller, sessionId: null, terminalId: null }
    const listed = (await tool('list_handoffs').call({}, shell)) as Handoff[]
    expect(listed.map((each) => each.title)).toEqual(['Merge PR 487', 'Install Xcode'])
  })

  it('lists every session with all, filtered by status', async () => {
    await tool('create_handoff').call(mergePr, caller)
    await tool('create_handoff').call({ ...mergePr, title: 'Install Xcode' }, otherCaller)
    await tool('complete_handoff').call({ id: 'handoff-1' }, caller)
    const listed = (await tool('list_handoffs').call(
      { all: true, status: 'open' },
      caller
    )) as Handoff[]
    expect(listed.map((each) => each.title)).toEqual(['Install Xcode'])
  })

  it('is marked read-only', () => {
    expect(tool('list_handoffs').annotations.readOnlyHint).toBe(true)
  })
})

describe('complete_handoff and reopen_handoff', () => {
  it('marks the handoff done by the agent', async () => {
    await tool('create_handoff').call(mergePr, caller)
    await tool('complete_handoff').call({ id: 'handoff-1' }, caller)
    expect(await store.get('handoff-1')).toMatchObject({ status: 'done', doneBy: 'agent' })
  })

  it('opens a done handoff again', async () => {
    await tool('create_handoff').call(mergePr, caller)
    await tool('complete_handoff').call({ id: 'handoff-1' }, caller)
    await tool('reopen_handoff').call({ id: 'handoff-1' }, caller)
    expect(await store.get('handoff-1')).toMatchObject({ status: 'open', doneBy: null })
  })

  it('answers a not-found error for an id it does not have', async () => {
    expect(await tool('complete_handoff').call({ id: 'missing' }, caller)).toEqual({
      error: 'not-found',
      message: 'No handoff has the id missing',
    })
  })
})
