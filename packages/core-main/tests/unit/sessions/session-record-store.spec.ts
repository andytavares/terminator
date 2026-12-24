import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { SessionSnapshot } from '../../../../core-shared/src/types/index'
import { makeTempDir } from '../../../../test-support/src/temp-dir'

let userData: string
let home: string

vi.mock('electron', () => ({ app: { getPath: () => userData } }))
vi.mock('node:os', async (importOriginal) => {
  const os = await importOriginal<typeof import('node:os')>()
  return { ...os, homedir: () => home }
})

const sessionContext = vi.hoisted(() => ({ deleted: [] as string[] }))

vi.mock('../../../src/integrations/session-context', () => ({
  deleteSessionContext: async (sessionId: string) => {
    sessionContext.deleted.push(sessionId)
  },
}))

async function load() {
  vi.resetModules()
  return import('../../../src/sessions/session-record-store')
}

const FILE = () => path.join(userData, 'session-records.json')

const SNAP: SessionSnapshot = {
  sessionId: 's1',
  projectId: 'p1',
  workspaceName: 'Northwind',
  projectName: 'northwind-api',
  branch: 'main',
  tabTitle: 'zsh',
  shell: '/bin/zsh',
  startedAt: '2026-09-15T10:02:00.000Z',
}

beforeEach(() => {
  userData = makeTempDir('session-record-store-')
  home = makeTempDir('session-record-store-home-')
  sessionContext.deleted.length = 0
  // The fixtures' dates are fixed; the 30-day retention measures from the clock.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-09-20T00:00:00.000Z') })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('session-record-store — loading', () => {
  it('starts empty when there is no file', async () => {
    const store = await load()
    await store.loadRecords()
    expect(store.listRecords()).toEqual([])
  })

  it('starts empty when the file is corrupt', async () => {
    fs.writeFileSync(FILE(), '{not json')
    const store = await load()
    await store.loadRecords()
    expect(store.listRecords()).toEqual([])
  })

  it('starts empty when the file is not an array', async () => {
    fs.writeFileSync(FILE(), JSON.stringify({ sessionId: 's1' }))
    const store = await load()
    await store.loadRecords()
    expect(store.listRecords()).toEqual([])
  })
})

describe('session-record-store — loading entries', () => {
  it('skips malformed entries but keeps the valid ones', async () => {
    const good = { ...SNAP, description: 'kept', link: null, updatedAt: SNAP.startedAt }
    fs.writeFileSync(
      FILE(),
      JSON.stringify([
        null,
        'x',
        { sessionId: 's2' },
        good,
        { ...good, sessionId: 's3', link: { tracker: 'asana', key: 'A-1' } },
      ])
    )
    const store = await load()
    await store.loadRecords()
    const records = store.listRecords()
    expect(records.map((r) => r.sessionId).sort()).toEqual(['s1', 's3'])
    // An unknown tracker loses its link, not the whole record.
    expect(records.find((r) => r.sessionId === 's3')?.link).toBeNull()
  })

  it('skips an entry without its start and update times', async () => {
    const stored = { ...SNAP, description: 'd', link: null, updatedAt: SNAP.startedAt }
    const { updatedAt: _updatedAt, ...noUpdate } = { ...stored, sessionId: 's2' }
    fs.writeFileSync(FILE(), JSON.stringify([stored, noUpdate]))
    const store = await load()
    await store.loadRecords()
    expect(store.listRecords().map((r) => r.sessionId)).toEqual(['s1'])
  })
})

describe('session-record-store — loading fields and retention', () => {
  it('reads a stored link, and gives a record with no tab title an empty one', async () => {
    const link = { tracker: 'linear', key: 'TAV-7' }
    const { tabTitle: _tabTitle, ...stored } = { ...SNAP, description: null, link }
    fs.writeFileSync(FILE(), JSON.stringify([{ ...stored, updatedAt: SNAP.startedAt }]))
    const store = await load()
    await store.loadRecords()
    expect(store.listRecords()[0]).toMatchObject({ link, tabTitle: '' })
  })

  it('prunes records closed more than 30 days ago on load', async () => {
    const old = {
      ...SNAP,
      description: 'old',
      link: null,
      updatedAt: SNAP.startedAt,
      closedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString(),
    }
    fs.writeFileSync(FILE(), JSON.stringify([old]))
    const store = await load()
    await store.loadRecords()
    expect(store.listRecords()).toEqual([])
  })
})

describe('session-record-store — writing', () => {
  it('creates a record with the session snapshot on first description', async () => {
    const store = await load()
    const record = await store.setDescription(SNAP, '  Reproducing the staging 429s  ')
    expect(record).toMatchObject({
      ...SNAP,
      description: 'Reproducing the staging 429s',
      link: null,
    })
    expect(record?.closedAt).toBeUndefined()
    expect(Date.parse(record?.updatedAt ?? '')).not.toBeNaN()
  })

  it('persists to disk and leaves no tmp file behind', async () => {
    const store = await load()
    await store.setDescription(SNAP, 'why')
    const onDisk = JSON.parse(fs.readFileSync(FILE(), 'utf8'))
    expect(onDisk).toHaveLength(1)
    expect(fs.existsSync(`${FILE()}.tmp`)).toBe(false)
  })

  it('survives a reload', async () => {
    const first = await load()
    await first.setDescription(SNAP, 'why')
    const second = await load()
    await second.loadRecords()
    expect(second.listRecords()[0]?.description).toBe('why')
  })
})

describe('session-record-store — later writes', () => {
  it('refreshes the snapshot on a later write', async () => {
    const store = await load()
    await store.setDescription(SNAP, 'why')
    const record = await store.setDescription({ ...SNAP, tabTitle: 'renamed' }, 'why still')
    expect(record?.tabTitle).toBe('renamed')
  })

  it('keeps newlines inside a description', async () => {
    const store = await load()
    const record = await store.setDescription(SNAP, 'line one\nline two')
    expect(record?.description).toBe('line one\nline two')
  })

  it('deletes an open record when its description is cleared and it has no link', async () => {
    const store = await load()
    await store.setDescription(SNAP, 'why')
    expect(await store.setDescription(SNAP, '   ')).toBeNull()
    expect(store.listRecords()).toEqual([])
  })
})

describe('session-record-store — clearing', () => {
  it('keeps the record when the description is cleared but a link remains', async () => {
    const store = await load()
    await store.setLink(SNAP, { tracker: 'linear', key: 'NW-88' })
    await store.setDescription(SNAP, 'why')
    const record = await store.setDescription(SNAP, null)
    expect(record).toMatchObject({ description: null, link: { tracker: 'linear', key: 'NW-88' } })
  })

  it('deletes the record when the last link is removed and there is no description', async () => {
    const store = await load()
    await store.setLink(SNAP, { tracker: 'linear', key: 'NW-88' })
    expect(await store.setLink(SNAP, null)).toBeNull()
    expect(store.listRecords()).toEqual([])
  })

  it('does not create a record for a clear on a session that has none', async () => {
    const store = await load()
    expect(await store.setDescription(SNAP, null)).toBeNull()
    expect(fs.existsSync(FILE())).toBe(false)
  })
})

describe('session-record-store — limits and closed records', () => {
  it('rejects a description over 500 characters', async () => {
    const store = await load()
    await expect(store.setDescription(SNAP, 'x'.repeat(501))).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    })
    expect(store.listRecords()).toEqual([])
  })

  it('accepts a description of exactly 500 characters', async () => {
    const store = await load()
    const record = await store.setDescription(SNAP, 'x'.repeat(500))
    expect(record?.description).toHaveLength(500)
  })

  it('rejects any write to a closed record', async () => {
    const store = await load()
    await store.setDescription(SNAP, 'why')
    await store.markClosed('s1', new Date('2026-09-15T11:00:00.000Z'))
    await expect(store.setDescription(SNAP, 'later')).rejects.toMatchObject({
      code: 'RECORD_CLOSED',
    })
    await expect(store.setLink(SNAP, null)).rejects.toMatchObject({ code: 'RECORD_CLOSED' })
  })
})

describe('session-record-store — closing', () => {
  it('stamps the close time', async () => {
    const store = await load()
    await store.setDescription(SNAP, 'why')
    await store.markClosed('s1', new Date('2026-09-15T11:00:00.000Z'))
    expect(store.listRecords()[0]?.closedAt).toBe('2026-09-15T11:00:00.000Z')
  })

  it('does nothing for a session without a record', async () => {
    const store = await load()
    await store.markClosed('nobody', new Date())
    expect(fs.existsSync(FILE())).toBe(false)
  })

  // Callers close a terminal without waiting: a failed write must not become an unhandled rejection.
  it('keeps the close in memory and resolves when the file cannot be written', async () => {
    const store = await load()
    await store.setDescription(SNAP, 'why')
    // A folder where the records file goes: the atomic rename onto it fails.
    fs.rmSync(FILE(), { force: true })
    fs.mkdirSync(path.join(FILE(), 'occupied'), { recursive: true })
    await expect(store.markClosed('s1', new Date('2026-09-15T11:00:00.000Z'))).resolves.toBe(
      undefined
    )
    expect(store.listRecords()[0]?.closedAt).toBe('2026-09-15T11:00:00.000Z')
  })
})

describe('session-record-store — closing once', () => {
  it('does not move the close time of an already-closed record', async () => {
    const store = await load()
    await store.setDescription(SNAP, 'why')
    await store.markClosed('s1', new Date('2026-09-15T11:00:00.000Z'))
    await store.markClosed('s1', new Date('2026-09-15T12:00:00.000Z'))
    expect(store.listRecords()[0]?.closedAt).toBe('2026-09-15T11:00:00.000Z')
  })

  it('deletes the session’s agent context when it closes', async () => {
    const store = await load()
    await store.setDescription(SNAP, 'why')
    await store.markClosed('s1', new Date('2026-09-15T11:00:00.000Z'))
    expect(sessionContext.deleted).toContain('s1')
  })
})

describe('session-record-store — the startup sweep', () => {
  it('closes every open record at its last update when swept', async () => {
    const open = { ...SNAP, description: 'why', link: null, updatedAt: '2026-09-14T09:00:00.000Z' }
    const closed = {
      ...open,
      sessionId: 's2',
      updatedAt: '2026-09-14T08:00:00.000Z',
      closedAt: '2026-09-14T08:30:00.000Z',
    }
    fs.writeFileSync(
      FILE(),
      JSON.stringify([
        { ...open, updatedAt: new Date().toISOString() },
        { ...closed, closedAt: new Date().toISOString() },
      ])
    )
    const store = await load()
    await store.loadRecords()
    const before = store.listRecords()
    await store.sweepOpenRecords()
    const after = store.listRecords()
    const s1 = after.find((r) => r.sessionId === 's1')
    expect(s1?.closedAt).toBe(before.find((r) => r.sessionId === 's1')?.updatedAt)
    expect(after.find((r) => r.sessionId === 's2')?.closedAt).toBe(
      before.find((r) => r.sessionId === 's2')?.closedAt
    )
  })
})

describe('session-record-store — announcing', () => {
  it('tells every subscriber about creates, updates, deletes and closes', async () => {
    const store = await load()
    const seen: Array<[string, string | null]> = []
    const off = store.onRecordChange((id, record) => seen.push([id, record?.description ?? null]))
    await store.setDescription(SNAP, 'one')
    await store.setDescription(SNAP, 'two')
    await store.markClosed('s1', new Date())
    off()
    await store.loadRecords()
    expect(seen).toEqual([
      ['s1', 'one'],
      ['s1', 'two'],
      ['s1', 'two'],
    ])
  })

  it('announces a delete with a null record', async () => {
    const store = await load()
    await store.setDescription(SNAP, 'one')
    const seen: Array<unknown> = []
    store.onRecordChange((_id, record) => seen.push(record))
    await store.setDescription(SNAP, null)
    expect(seen).toEqual([null])
  })
})

const CONVERSATION = {
  agentId: 'claude',
  transport: 'tui' as const,
  sessionId: 'b610a882-41f3-4833-a6a3-dc3a33aea060',
  transcriptPath: '/transcripts/b610a882.jsonl',
  cwd: '/code/northwind-api',
  branch: null,
  capturedAt: '2026-09-15T18:00:00.000Z',
}

describe('session-record-store — the conversation that ran in a session', () => {
  it('keeps a record for a session whose only context is its conversation', async () => {
    const store = await load()
    const record = await store.setAgent(SNAP, CONVERSATION)
    expect(record).toMatchObject({ ...SNAP, description: null, link: null, agent: CONVERSATION })
    expect(store.listRecords()).toHaveLength(1)
  })

  it('replaces the conversation when a second one runs in the same terminal', async () => {
    const store = await load()
    await store.setAgent(SNAP, CONVERSATION)
    const record = await store.setAgent(SNAP, { ...CONVERSATION, sessionId: 'second' })
    expect(record?.agent?.sessionId).toBe('second')
    expect(store.listRecords()).toHaveLength(1)
  })
})

describe('session-record-store — the conversation outlives the rest', () => {
  it('keeps the record when the description and link go but the conversation stays', async () => {
    const store = await load()
    await store.setAgent(SNAP, CONVERSATION)
    await store.setDescription(SNAP, 'why')
    expect(await store.setDescription(SNAP, null)).toMatchObject({ agent: CONVERSATION })
    expect(store.listRecords()).toHaveLength(1)
  })

  it('deletes the record only when nothing at all is left', async () => {
    const store = await load()
    await store.setAgent(SNAP, CONVERSATION)
    expect(await store.setAgent(SNAP, null)).toBeNull()
    expect(store.listRecords()).toEqual([])
  })
})

describe('session-record-store — the conversation across restarts', () => {
  it('survives a reload, a close and the startup sweep', async () => {
    const first = await load()
    await first.setAgent(SNAP, CONVERSATION)
    await first.markClosed('s1', new Date('2026-09-15T19:00:00.000Z'))
    const second = await load()
    await second.loadRecords()
    await second.sweepOpenRecords()
    expect(second.listRecords()[0]?.agent).toEqual(CONVERSATION)
  })

  // The case a restart actually looks like: the app went away without closing
  // anything, so the sweep is what closes the session. The conversation has to
  // survive that, or every restart loses exactly the work worth resuming.
  it('keeps the conversation of a session the sweep closes after a crash', async () => {
    const first = await load()
    await first.setAgent(SNAP, CONVERSATION)
    const second = await load()
    await second.loadRecords()
    await second.sweepOpenRecords()
    const swept = second.listRecords()[0]
    expect(swept?.closedAt).toBeDefined()
    expect(swept?.agent).toEqual(CONVERSATION)
  })
})

describe('session-record-store — unreadable conversations', () => {
  it('drops an unreadable conversation on load rather than the record', async () => {
    const first = await load()
    await first.setDescription(SNAP, 'why')
    const onDisk = JSON.parse(fs.readFileSync(FILE(), 'utf8'))
    onDisk[0].agent = { provider: 'some-other-agent', sessionId: 'x' }
    fs.writeFileSync(FILE(), JSON.stringify(onDisk))
    const second = await load()
    await second.loadRecords()
    expect(second.listRecords()[0]).toMatchObject({ description: 'why', agent: null })
  })
})

async function storedAgent(agent: unknown) {
  const first = await load()
  await first.setDescription(SNAP, 'why')
  const onDisk = JSON.parse(fs.readFileSync(FILE(), 'utf8'))
  onDisk[0].agent = agent
  fs.writeFileSync(FILE(), JSON.stringify(onDisk))
  const second = await load()
  await second.loadRecords()
  return second.listRecords()[0]?.agent
}

describe('session-record-store — conversations stored by an earlier version', () => {
  it('reads a provider record as a Claude conversation in a terminal', async () => {
    const old = { provider: 'claude', sessionId: 'c1', transcriptPath: '/t.jsonl', cwd: '/c' }
    expect(await storedAgent(old)).toMatchObject({
      agentId: 'claude',
      transport: 'tui',
      sessionId: 'c1',
      transcriptPath: '/t.jsonl',
    })
  })

  it('reads an agent tab conversation, with or without a transcript', async () => {
    const tab = { agentId: 'opencode', transport: 'acp', sessionId: 'a1', cwd: '/c' }
    expect(await storedAgent({ ...tab, transcriptPath: null })).toMatchObject({
      agentId: 'opencode',
      transport: 'acp',
      transcriptPath: null,
    })
    expect(await storedAgent({ ...tab, transcriptPath: '/t.jsonl' })).toMatchObject({
      transcriptPath: '/t.jsonl',
    })
  })
})

describe('session-record-store — the branch of a stored conversation', () => {
  it('reads a conversation stored before branches were kept as having no branch', async () => {
    const { branch: _none, ...before } = CONVERSATION
    expect(await storedAgent(before)).toMatchObject({
      sessionId: CONVERSATION.sessionId,
      branch: null,
    })
  })

  it('keeps a stored branch', async () => {
    expect(await storedAgent({ ...CONVERSATION, branch: 'pr-42' })).toMatchObject({
      branch: 'pr-42',
    })
  })

  it('reads an empty stored branch as no branch', async () => {
    expect(await storedAgent({ ...CONVERSATION, branch: '' })).toMatchObject({ branch: null })
  })
})

describe('session-record-store — the other folders of a stored conversation', () => {
  it('keeps the other folders across a reload', async () => {
    const folders = ['/code/northwind-web', '/code/northwind-docs']
    expect(await storedAgent({ ...CONVERSATION, additionalDirectories: folders })).toMatchObject({
      additionalDirectories: folders,
    })
  })

  it('keeps only the folders that are non-empty strings', async () => {
    const stored = { ...CONVERSATION, additionalDirectories: ['/code/web', 7, null, ''] }
    expect(await storedAgent(stored)).toMatchObject({ additionalDirectories: ['/code/web'] })
  })

  it('reads a conversation with no other folders as having none', async () => {
    expect(await storedAgent(CONVERSATION)).not.toHaveProperty('additionalDirectories')
  })

  it('reads stored other folders that are not a list as none', async () => {
    const stored = { ...CONVERSATION, additionalDirectories: '/code/web' }
    expect(await storedAgent(stored)).not.toHaveProperty('additionalDirectories')
  })
})

describe('session-record-store — conversations stored by an earlier version, invalid', () => {
  it('drops a terminal conversation that has no transcript', async () => {
    const bad = {
      agentId: 'claude',
      transport: 'tui',
      sessionId: 'c1',
      transcriptPath: null,
      cwd: '/c',
    }
    expect(await storedAgent(bad)).toBeNull()
  })
})

describe('session-record-store — conversations of closed sessions', () => {
  it('refuses a conversation for a closed session', async () => {
    const store = await load()
    await store.setDescription(SNAP, 'why')
    await store.markClosed('s1', new Date())
    await expect(store.setAgent(SNAP, CONVERSATION)).rejects.toMatchObject({
      code: 'RECORD_CLOSED',
    })
  })
})

const RESUMED: SessionSnapshot = { ...SNAP, sessionId: 's2', tabTitle: 'claude' }

describe('session-record-store — transfer', () => {
  it('moves everything the old session held to the new one, and forgets the old', async () => {
    const store = await load()
    await store.setAgent(SNAP, CONVERSATION)
    await store.setDescription(SNAP, 'Reproducing the staging 429s')
    await store.setLink(SNAP, { tracker: 'linear', key: 'NW-88' })
    await store.markClosed('s1', new Date())

    const moved = await store.transfer('s1', RESUMED)
    expect(moved).toMatchObject({
      sessionId: 's2',
      description: 'Reproducing the staging 429s',
      link: { tracker: 'linear', key: 'NW-88' },
      agent: CONVERSATION,
    })
    expect(moved?.closedAt).toBeUndefined()
    expect(store.listRecords().map((r) => r.sessionId)).toEqual(['s2'])
  })

  it('does nothing for a session that had no record', async () => {
    const store = await load()
    expect(await store.transfer('nobody', RESUMED)).toBeNull()
    expect(store.listRecords()).toEqual([])
  })
})

describe('session-record-store — transfer announcements', () => {
  it('announces both the new record and the old one going', async () => {
    const store = await load()
    await store.setAgent(SNAP, CONVERSATION)
    const seen: Array<[string, boolean]> = []
    store.onRecordChange((id, record) => seen.push([id, record !== null]))
    await store.transfer('s1', RESUMED)
    expect(seen).toEqual([
      ['s1', false],
      ['s2', true],
    ])
  })
})

describe('session-record-store — forgetting', () => {
  // Asked to forget a session: everything the record held goes with it.
  it('forgets a closed record for good', async () => {
    const store = await load()
    await store.setDescription(SNAP, 'why')
    await store.markClosed('s1', new Date('2026-09-15T19:00:00.000Z'))
    expect(await store.forget('s1')).toBe(true)
    expect(store.listRecords()).toEqual([])

    const reloaded = await load()
    await reloaded.loadRecords()
    expect(reloaded.listRecords()).toEqual([])
  })

  it('deletes the session’s agent context when it is forgotten', async () => {
    const store = await load()
    await store.setDescription(SNAP, 'why')
    await store.markClosed('s1', new Date('2026-09-15T19:00:00.000Z'))
    sessionContext.deleted.length = 0
    await store.forget('s1')
    expect(sessionContext.deleted).toContain('s1')
  })
})

describe('session-record-store — forgetting what retention drops', () => {
  it('deletes the agent context of a record dropped by retention on load', async () => {
    const stale = {
      ...SNAP,
      sessionId: 'stale',
      description: 'old',
      link: null,
      updatedAt: SNAP.startedAt,
      closedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString(),
    }
    fs.writeFileSync(FILE(), JSON.stringify([stale]))
    const store = await load()
    await store.loadRecords()
    expect(sessionContext.deleted).toContain('stale')
  })
})

describe('session-record-store — what cannot be forgotten', () => {
  it('refuses to forget a session that is still open', async () => {
    const store = await load()
    await store.setDescription(SNAP, 'why')
    expect(await store.forget('s1')).toBe(false)
    expect(store.listRecords()).toHaveLength(1)
  })

  it('has nothing to forget for a session it never recorded', async () => {
    const store = await load()
    expect(await store.forget('nope')).toBe(false)
  })

  it('tells every surface the forgotten record has gone', async () => {
    const seen: Array<[string, unknown]> = []
    const store = await load()
    await store.setDescription(SNAP, 'why')
    await store.markClosed('s1', new Date('2026-09-15T19:00:00.000Z'))
    const off = store.onRecordChange((id, record) => seen.push([id, record]))
    await store.forget('s1')
    off()
    expect(seen).toEqual([['s1', null]])
  })
})

const HOUR = 60 * 60 * 1000

describe('session-record-store — the operator’s retention', () => {
  it('drops a closed record on load once it is older than the configured retention', async () => {
    const closedTwoHoursAgo = {
      ...SNAP,
      description: 'why',
      link: null,
      updatedAt: SNAP.startedAt,
      closedAt: new Date(Date.now() - 2 * HOUR).toISOString(),
    }
    fs.writeFileSync(FILE(), JSON.stringify([closedTwoHoursAgo]))
    const store = await load()
    store.configureRetention(() => HOUR)
    await store.loadRecords()
    expect(store.listRecords()).toEqual([])
    expect(store.closedRetentionMs()).toBe(HOUR)
  })
})

describe('session-record-store — the hourly purge', () => {
  it('purges hourly: a record closed under the retention goes once it passes it, and is announced', async () => {
    const store = await load()
    store.configureRetention(() => 24 * HOUR)
    await store.setDescription(SNAP, 'why')
    await store.markClosed('s1', new Date(Date.now() - 23 * HOUR))
    const scheduled: Array<{ purge: () => void; every: number | undefined }> = []
    const schedule = ((purge: () => void, every?: number) => {
      scheduled.push({ purge, every })
      return { unref: () => undefined }
    }) as unknown as typeof setInterval
    const announced: Array<[string, unknown]> = []
    store.onRecordChange((id, record) => announced.push([id, record]))
    store.startPurging(schedule)
    expect(scheduled.map((s) => s.every)).toEqual([HOUR])

    scheduled[0].purge()
    expect(store.listRecords()).toHaveLength(1)

    vi.setSystemTime(Date.now() + 2 * HOUR)
    scheduled[0].purge()
    expect(store.listRecords()).toEqual([])
    expect(announced).toEqual([['s1', null]])
  })
})

const PAGE = {
  kind: 'page' as const,
  label: 'release-plan',
  url: 'https://claude.ai/artifact/YJeSCmFWK1GJC8X9ZXUpVf',
}
const PULL_REQUEST = {
  kind: 'pull-request' as const,
  label: 'northwind-api#88',
  url: 'https://github.com/northwind/northwind-api/pull/88',
}

describe('session-record-store — what the agent made', () => {
  it('keeps the outputs across a reload', async () => {
    const first = await load()
    await first.setAgent(SNAP, CONVERSATION)
    await first.setOutputs('s1', [PAGE, PULL_REQUEST])
    const second = await load()
    await second.loadRecords()
    expect(second.listRecords()[0]?.outputs).toEqual([PAGE, PULL_REQUEST])
  })

  it('announces the record with its new outputs', async () => {
    const store = await load()
    await store.setAgent(SNAP, CONVERSATION)
    const seen: unknown[] = []
    store.onRecordChange((_id, record) => seen.push(record?.outputs))
    await store.setOutputs('s1', [PAGE])
    expect(seen).toEqual([[PAGE]])
  })
})

describe('session-record-store — the folders of an agent session', () => {
  it('keeps the folders across a reload', async () => {
    const first = await load()
    await first.setAgent(SNAP, CONVERSATION)
    await first.setAdditionalDirectories('s1', ['/code/docs', '/code/api'])
    const second = await load()
    await second.loadRecords()
    expect(second.listRecords()[0]?.agent?.additionalDirectories).toEqual([
      '/code/docs',
      '/code/api',
    ])
  })

  it('announces the record with its new folders', async () => {
    const store = await load()
    await store.setAgent(SNAP, CONVERSATION)
    const seen: unknown[] = []
    store.onRecordChange((_id, record) => seen.push(record?.agent?.additionalDirectories))
    await store.setAdditionalDirectories('s1', ['/code/docs'])
    expect(seen).toEqual([['/code/docs']])
  })

  it('drops the folders from the conversation when none are left', async () => {
    const store = await load()
    await store.setAgent(SNAP, { ...CONVERSATION, additionalDirectories: ['/code/docs'] })
    await store.setAdditionalDirectories('s1', [])
    expect(store.listRecords()[0]?.agent).toEqual(CONVERSATION)
  })
})

describe('session-record-store — folders that change nothing', () => {
  it('neither writes nor announces a list that did not change', async () => {
    const store = await load()
    await store.setAgent(SNAP, { ...CONVERSATION, additionalDirectories: ['/code/docs'] })
    fs.rmSync(FILE())
    const seen: unknown[] = []
    store.onRecordChange((id) => seen.push(id))
    await store.setAdditionalDirectories('s1', ['/code/docs'])
    expect(seen).toEqual([])
    expect(fs.existsSync(FILE())).toBe(false)
  })

  it('changes no record that has no agent, is closed, or does not exist', async () => {
    const store = await load()
    await store.setDescription(SNAP, 'why')
    await store.setAdditionalDirectories('s1', ['/code/docs'])
    await store.setAdditionalDirectories('nobody', ['/code/docs'])
    expect(store.listRecords()[0]?.agent).toBeNull()
    await store.setAgent(SNAP, CONVERSATION)
    await store.markClosed('s1', new Date())
    await store.setAdditionalDirectories('s1', ['/code/docs'])
    expect(store.listRecords()[0]?.agent?.additionalDirectories).toBeUndefined()
  })
})

describe('session-record-store — outputs that change nothing', () => {
  it('neither writes nor announces outputs that did not change', async () => {
    const store = await load()
    await store.setAgent(SNAP, CONVERSATION)
    await store.setOutputs('s1', [PAGE])
    fs.rmSync(FILE())
    const seen: unknown[] = []
    store.onRecordChange((id) => seen.push(id))
    await store.setOutputs('s1', [{ ...PAGE }])
    expect(seen).toEqual([])
    expect(fs.existsSync(FILE())).toBe(false)
  })

  it('creates no record for outputs of a session that has none', async () => {
    const store = await load()
    await store.setOutputs('s1', [PAGE])
    expect(store.listRecords()).toEqual([])
  })
})

describe('session-record-store — outputs beside the other fields', () => {
  it('keeps the outputs when the description changes', async () => {
    const store = await load()
    await store.setAgent(SNAP, CONVERSATION)
    await store.setOutputs('s1', [PAGE])
    expect((await store.setDescription(SNAP, 'why'))?.outputs).toEqual([PAGE])
  })

  it('moves the outputs with the rest on a transfer', async () => {
    const store = await load()
    await store.setAgent(SNAP, CONVERSATION)
    await store.setOutputs('s1', [PULL_REQUEST])
    await store.markClosed('s1', new Date())
    expect((await store.transfer('s1', RESUMED))?.outputs).toEqual([PULL_REQUEST])
  })

  it('drops stored outputs that are not a page or pull request with a label and link', async () => {
    const stored = { ...SNAP, description: 'kept', link: null, updatedAt: SNAP.startedAt }
    const bad = [null, { ...PAGE, kind: 'issue' }, { ...PAGE, url: 7 }, { kind: 'page' }]
    fs.writeFileSync(FILE(), JSON.stringify([{ ...stored, outputs: [...bad, PAGE] }]))
    const store = await load()
    await store.loadRecords()
    expect(store.listRecords()[0]?.outputs).toEqual([PAGE])
  })
})

/** A chat's folder with an underscore, and the transcript Claude Code wrote for it. */
function chatWithTranscript(sessionId: string): { cwd: string; transcript: string } {
  const cwd = path.join(makeTempDir('chat-'), 'jp_s9')
  fs.mkdirSync(cwd)
  const folder = path.join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  fs.mkdirSync(folder, { recursive: true })
  const transcript = path.join(folder, `${sessionId}.jsonl`)
  fs.writeFileSync(transcript, '')
  return { cwd, transcript }
}

/** A Claude conversation of session c1, stored with `transcriptPath`. */
function storedClaude(cwd: string, transcriptPath: string, transport = 'acp') {
  return storedAgent({ agentId: 'claude', transport, sessionId: 'c1', cwd, transcriptPath })
}

const OLD_SPELLING = () => path.join(home, 'old-spelling', 'c1.jsonl')

describe('session-record-store — a chat transcript stored under the old folder name', () => {
  it('points a Claude chat at the transcript Claude Code wrote, when the stored one is missing', async () => {
    const { cwd, transcript } = chatWithTranscript('c1')
    expect(await storedClaude(cwd, OLD_SPELLING())).toMatchObject({ transcriptPath: transcript })
  })
})

describe('session-record-store — a chat transcript that needs no repair', () => {
  it('keeps a stored transcript that exists', async () => {
    const { cwd } = chatWithTranscript('c1')
    const kept = path.join(home, 'moved.jsonl')
    fs.writeFileSync(kept, '')
    expect(await storedClaude(cwd, kept)).toMatchObject({ transcriptPath: kept })
  })

  it('keeps the stored transcript when Claude Code wrote none either', async () => {
    const cwd = makeTempDir('chat-')
    expect(await storedClaude(cwd, OLD_SPELLING())).toMatchObject({
      transcriptPath: OLD_SPELLING(),
    })
  })

  it('leaves a terminal conversation alone', async () => {
    const { cwd } = chatWithTranscript('c1')
    expect(await storedClaude(cwd, OLD_SPELLING(), 'tui')).toMatchObject({
      transcriptPath: OLD_SPELLING(),
    })
  })
})
