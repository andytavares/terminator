import { describe, it, expect } from 'vitest'
import { buildSessionFacts } from '../../../../src/sidebar/session-facts'
import {
  SCRATCH_PROJECT_ID,
  type IssueLink,
  type Project,
  type SessionRecordListing,
  type TerminalSession,
  type Workspace,
} from '../../../../../core-shared/src/types/index'

const workspace: Workspace = {
  id: 'w1',
  name: 'Northwind',
  folderPath: '/code/nw',
  color: '#3fa39a',
  tags: ['client', 'api'],
  createdAt: '',
  updatedAt: '',
}

const project: Project = {
  id: 'p1',
  workspaceId: 'w1',
  name: 'northwind-api',
  gitBranch: 'nw-88-rate-limits',
  isWorktree: false,
  createdAt: '',
  updatedAt: '',
}

const session: TerminalSession = {
  id: 's1',
  projectId: 'p1',
  tabTitle: 'claude',
  status: 'active',
  type: 'human',
  scrollbackLimit: 1000,
  createdAt: '2026-09-15T10:00:00.000Z',
  lastActivityAt: 500,
  agentState: 'working',
  shell: '/bin/zsh',
}

function record(patch: Partial<SessionRecordListing> = {}): SessionRecordListing {
  return {
    sessionId: 's1',
    projectId: 'p1',
    workspaceName: 'Northwind',
    projectName: 'northwind-api',
    branch: 'main',
    tabTitle: 'zsh',
    shell: '/bin/zsh',
    description: 'Reproducing the staging 429s',
    link: null,
    agent: null,
    resumable: false,
    startedAt: '2026-09-15T10:00:00.000Z',
    updatedAt: '2026-09-15T10:30:00.000Z',
    ...patch,
  }
}

const empty = {
  sessions: [] as TerminalSession[],
  records: [] as SessionRecordListing[],
  projects: [project],
  workspaces: [workspace],
  projectLinks: new Map<string, IssueLink | null>(),
}

describe('buildSessionFacts', () => {
  it('describes an open session from where it lives', () => {
    const [facts] = buildSessionFacts({
      ...empty,
      sessions: [{ ...session, busy: true, latestLine: '14 passed, 2 failed' }],
    })
    expect(facts).toMatchObject({
      sessionId: 's1',
      name: 'claude',
      state: 'working',
      isClosed: false,
      projectId: 'p1',
      workspaceName: 'Northwind',
      workspaceColor: '#3fa39a',
      projectName: 'northwind-api',
      branch: 'nw-88-rate-limits',
      shell: '/bin/zsh',
      tags: ['client', 'api'],
      workItem: null,
      description: null,
      lastActivityAt: 500,
      closedAt: null,
      latestLine: '14 passed, 2 failed',
    })
  })
})

describe("buildSessionFacts — derives the state from the session's signals, since nothing stores it", () => {
  it("derives the state from the session's signals, since nothing stores it", () => {
    const stored = { ...session, agentState: 'idle' as const }
    const facts = buildSessionFacts({
      ...empty,
      sessions: [{ ...stored, id: 'bell', bellCount: 1 }],
    })
    expect(facts.map((f) => [f.sessionId, f.state])).toEqual([['bell', 'awaiting-input']])
  })

  it('lists every open session exactly once', () => {
    const facts = buildSessionFacts({
      ...empty,
      sessions: [session, { ...session, id: 's2' }],
    })
    expect(facts.map((f) => f.sessionId)).toEqual(['s1', 's2'])
  })
})

describe("buildSessionFacts — adds the agent tag to an agent session, after the workspace's own tags", () => {
  it("adds the agent tag to an agent session, after the workspace's own tags", () => {
    const [facts] = buildSessionFacts({ ...empty, sessions: [{ ...session, type: 'agent' }] })
    expect(facts.tags).toEqual(['client', 'api', 'agent'])
  })

  it('carries the description and own link from the record', () => {
    const [facts] = buildSessionFacts({
      ...empty,
      sessions: [session],
      records: [record({ link: { tracker: 'linear', key: 'NW-88' } })],
    })
    expect(facts.description).toBe('Reproducing the staging 429s')
    expect(facts.workItem).toEqual({ source: 'session', ref: { tracker: 'linear', key: 'NW-88' } })
  })
})

describe("buildSessionFacts — uses the project's link when the session has none", () => {
  it("uses the project's link when the session has none", () => {
    const link: IssueLink = {
      projectId: 'p1',
      tracker: 'linear',
      key: 'NW-91',
      injectContext: true,
      linkedAt: '',
    }
    const [facts] = buildSessionFacts({
      ...empty,
      sessions: [session],
      projectLinks: new Map([['p1', link]]),
    })
    expect(facts.workItem).toEqual({ source: 'project', ref: { tracker: 'linear', key: 'NW-91' } })
  })

  it('reads a session whose process exited as exited, but not closed', () => {
    const [facts] = buildSessionFacts({
      ...empty,
      sessions: [{ ...session, status: 'closed', agentState: 'exited' }],
    })
    expect(facts.state).toBe('exited')
    expect(facts.isClosed).toBe(false)
  })
})

describe('buildSessionFacts — includes a closed record, read from its snapshot', () => {
  it('includes a closed record, read from its snapshot', () => {
    const [facts] = buildSessionFacts({
      ...empty,
      records: [record({ closedAt: '2026-09-15T11:00:00.000Z' })],
    })
    expect(facts).toMatchObject({
      sessionId: 's1',
      name: 'zsh',
      state: 'exited',
      isClosed: true,
      workspaceName: 'Northwind',
      workspaceColor: null,
      projectName: 'northwind-api',
      branch: 'main',
      closedAt: '2026-09-15T11:00:00.000Z',
      lastActivityAt: Date.parse('2026-09-15T11:00:00.000Z'),
      latestLine: '',
      tags: [],
    })
  })
})

describe('buildSessionFacts — does not list a record twice when its session is still open', () => {
  it('does not list a record twice when its session is still open', () => {
    const facts = buildSessionFacts({
      ...empty,
      sessions: [session],
      records: [record({ closedAt: '2026-09-15T11:00:00.000Z' })],
    })
    expect(facts).toHaveLength(1)
    expect(facts[0].isClosed).toBe(false)
  })

  it('does not list an open record without its session', () => {
    expect(buildSessionFacts({ ...empty, records: [record()] })).toEqual([])
  })

  it('keeps a session whose project has gone, with no location', () => {
    const [facts] = buildSessionFacts({ ...empty, sessions: [{ ...session, projectId: 'gone' }] })
    expect(facts).toMatchObject({
      workspaceName: null,
      projectName: null,
      branch: null,
      workspaceColor: null,
      tags: [],
    })
  })
})

describe('buildSessionFacts — gives a scratch terminal no location and no colour', () => {
  it('gives a scratch terminal no location and no colour', () => {
    const [facts] = buildSessionFacts({
      ...empty,
      sessions: [{ ...session, projectId: SCRATCH_PROJECT_ID }],
    })
    expect(facts.projectId).toBeNull()
    expect(facts.workspaceColor).toBeNull()
  })

  it('has no branch for a project that is not a git branch, rather than repeating its name', () => {
    const plain = { ...project, id: 'p2', gitBranch: undefined }
    const [facts] = buildSessionFacts({
      ...empty,
      projects: [plain],
      sessions: [{ ...session, projectId: 'p2' }],
    })
    expect(facts.projectName).toBe('northwind-api')
    expect(facts.branch).toBeNull()
  })

  it('carries lastAttendedAt from an open session, and null when it never attended', () => {
    const [attended] = buildSessionFacts({
      ...empty,
      sessions: [{ ...session, lastAttendedAt: 12345 }],
    })
    expect(attended.lastAttendedAt).toBe(12345)

    const [never] = buildSessionFacts({ ...empty, sessions: [session] })
    expect(never.lastAttendedAt).toBeNull()
  })
})

describe('buildSessionFacts — has no lastAttendedAt for a closed record', () => {
  it('has no lastAttendedAt and no ask time for a closed record', () => {
    const [facts] = buildSessionFacts({
      ...empty,
      records: [record({ closedAt: '2026-09-15T11:00:00.000Z' })],
    })
    expect(facts.lastAttendedAt).toBeNull()
    expect(facts.askedAt).toBeNull()
  })

  it('leaves the shell out when it is not known', () => {
    const [facts] = buildSessionFacts({ ...empty, sessions: [{ ...session, shell: undefined }] })
    expect(facts.shell).toBeNull()
  })

  it('builds the snapshot a write needs', () => {
    const [facts] = buildSessionFacts({ ...empty, sessions: [session] })
    expect(facts.snapshot).toEqual({
      sessionId: 's1',
      projectId: 'p1',
      workspaceName: 'Northwind',
      projectName: 'northwind-api',
      branch: 'nw-88-rate-limits',
      tabTitle: 'claude',
      shell: '/bin/zsh',
      startedAt: '2026-09-15T10:00:00.000Z',
    })
  })
})

describe('buildSessionFacts — carries a choice prompt from the session', () => {
  it('carries a choice prompt from the session', () => {
    const prompt = { question: 'Proceed?', options: [{ number: 1, label: 'Yes' }] }
    const [facts] = buildSessionFacts({
      ...empty,
      sessions: [{ ...session, choicePrompt: prompt }],
    })
    expect(facts.choicePrompt).toEqual(prompt)
  })
})

describe('buildSessionFacts — carries an agent ask from the session', () => {
  it('carries what the agent asked, and nothing for a session with no ask', () => {
    const agentAsk = { message: 'Allow Bash?', since: '2026-10-18T10:00:00.000Z' }
    const [asking, quiet] = buildSessionFacts({
      ...empty,
      sessions: [
        { ...session, agentAsk },
        { ...session, id: 'quiet' },
      ],
    })
    expect(asking.askMessage).toBe('Allow Bash?')
    expect(asking.state).toBe('awaiting-input')
    expect(quiet.askMessage).toBeNull()
  })
})

describe('buildSessionFacts — when the session started asking', () => {
  it('takes the time the agent reported, over the time core guessed', () => {
    const agentAsk = { message: 'Allow Bash?', since: '2026-10-18T10:00:00.000Z' }
    const [facts] = buildSessionFacts({
      ...empty,
      sessions: [{ ...session, agentAsk, askedAt: 7 }],
    })
    expect(facts.askedAt).toBe(Date.parse('2026-10-18T10:00:00.000Z'))
  })

  it('takes the time core guessed when the agent reported none, and null when neither', () => {
    const [guessed, quiet] = buildSessionFacts({
      ...empty,
      sessions: [
        { ...session, askedAt: 7 },
        { ...session, id: 'quiet' },
      ],
    })
    expect(guessed.askedAt).toBe(7)
    expect(quiet.askedAt).toBeNull()
  })
})

describe('buildSessionFacts — carries the conversation from the record', () => {
  it('carries the conversation that ran in the session, and whether it can come back', () => {
    const conversation = {
      agentId: 'claude',
      transport: 'tui' as const,
      sessionId: 'conv-1',
      transcriptPath: '/t/conv-1.jsonl',
      cwd: '/code/northwind-api',
      branch: null,
      capturedAt: '2026-09-15T10:30:00.000Z',
    }
    const [facts] = buildSessionFacts({
      ...empty,
      sessions: [session],
      records: [record({ agent: conversation, resumable: true })],
    })
    expect(facts.agent).toEqual(conversation)
    expect(facts.resumable).toBe(true)
  })
})

describe('buildSessionFacts — has no conversation for a session nothing reported one for', () => {
  it('has no conversation for a session nothing reported one for', () => {
    const [facts] = buildSessionFacts({ ...empty, sessions: [session] })
    expect(facts.agent).toBeNull()
    expect(facts.resumable).toBe(false)
  })

  it("carries a closed session's conversation from its record", () => {
    const conversation = {
      agentId: 'claude',
      transport: 'tui' as const,
      sessionId: 'conv-2',
      transcriptPath: '/t/conv-2.jsonl',
      cwd: '/code/northwind-api',
      branch: null,
      capturedAt: '2026-09-15T10:30:00.000Z',
    }
    const [facts] = buildSessionFacts({
      ...empty,
      records: [
        record({ closedAt: '2026-09-15T11:00:00.000Z', agent: conversation, resumable: true }),
      ],
    })
    expect(facts).toMatchObject({ isClosed: true, agent: conversation, resumable: true })
  })
})

describe('buildSessionFacts — leaves Closed once its record has moved to the session that resumed it', () => {
  // What resuming leaves behind: the record moved off the closed session onto
  // the terminal that took it over. It must read as one open session, not as a
  // live one beside a ghost of itself under Closed.
  it('leaves Closed once its record has moved to the session that resumed it', () => {
    const conversation = {
      agentId: 'claude',
      transport: 'tui' as const,
      sessionId: 'conv-3',
      transcriptPath: '/t/conv-3.jsonl',
      cwd: '/code/northwind-api',
      branch: null,
      capturedAt: '2026-09-15T10:30:00.000Z',
    }
    const facts = buildSessionFacts({
      ...empty,
      sessions: [{ ...session, id: 's2' }],
      records: [record({ sessionId: 's2', description: 'why', agent: conversation })],
    })
    expect(facts).toHaveLength(1)
    expect(facts[0]).toMatchObject({ sessionId: 's2', isClosed: false, description: 'why' })
  })
})

describe('buildSessionFacts — told or guessed', () => {
  const build = (patch: Partial<typeof session>) =>
    buildSessionFacts({ ...empty, sessions: [{ ...session, ...patch }] })[0]

  it('says which signal inferred an ask', () => {
    expect(build({ bellCount: 1 })).toMatchObject({ askInferred: true, askSignal: 'bell' })
  })

  it('says what running comes from: the agent’s turn, output, or nothing', () => {
    expect(build({ agentTurn: true }).runningFrom).toBe('agent-turn')
    expect(build({ busy: true }).runningFrom).toBe('output')
    expect(build({ agentTurn: false, busy: true }).runningFrom).toBeNull()
    expect(build({}).runningFrom).toBeNull()
  })
})

const conversationOn = (branch: string | null) => ({
  agentId: 'claude',
  transport: 'tui' as const,
  sessionId: 'conv-1',
  transcriptPath: null,
  cwd: '/code/northwind-api-worktree',
  branch,
  capturedAt: '2026-09-15T10:30:00.000Z',
})

describe("buildSessionFacts — prefers an open session's agent branch to the project's", () => {
  const build = (branch: string | null) =>
    buildSessionFacts({
      ...empty,
      sessions: [session],
      records: [record({ agent: conversationOn(branch) })],
    })[0]

  it('shows the session on the branch its agent reports', () => {
    expect(build('feature-x').branch).toBe('feature-x')
  })

  it("keeps the project's branch when the agent reports none", () => {
    expect(build(null).branch).toBe('nw-88-rate-limits')
  })
})

describe("buildSessionFacts — prefers a closed session's agent branch to the record's", () => {
  const build = (branch: string | null) =>
    buildSessionFacts({
      ...empty,
      records: [record({ closedAt: '2026-09-15T11:00:00.000Z', agent: conversationOn(branch) })],
    })[0]

  it('shows the session on the branch its agent reported', () => {
    expect(build('feature-x').branch).toBe('feature-x')
  })

  it("keeps the record's branch when the agent reported none", () => {
    expect(build(null).branch).toBe('main')
  })
})

describe('buildSessionFacts — carries what the agent made from the record', () => {
  const outputs = [
    { kind: 'page' as const, label: 'plan.html', url: 'https://claude.ai/artifact/plan' },
    { kind: 'pull-request' as const, label: 'api#48', url: 'https://github.com/o/api/pull/48' },
  ]

  it.each([
    ['an open', { sessions: [session], records: [record({ outputs })] }],
    ['a closed', { records: [record({ outputs, closedAt: '2026-09-15T11:00:00.000Z' })] }],
  ])("carries %s session's pages and pull requests", (_kind, input) => {
    const [facts] = buildSessionFacts({ ...empty, ...input })
    expect(facts.outputs).toEqual(outputs)
  })

  it('has no outputs for a record that recorded none', () => {
    const [facts] = buildSessionFacts({ ...empty, sessions: [session], records: [record()] })
    expect(facts.outputs).toEqual([])
  })
})
