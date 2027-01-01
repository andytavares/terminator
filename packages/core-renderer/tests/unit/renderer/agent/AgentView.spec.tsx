import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AgentPermissionAsk, AgentUpdate } from '@terminator/extension-sdk'
import type { AgentQuestionsAsk } from '../../../../../core-shared/src/types/index'
import type { QueuedMessage } from '../../../../../core-shared/src/schemas/agents.schema'

import { AgentView } from '../../../../src/components/agent/AgentView'
import { AgentMarkdown } from '../../../../src/components/agent/AgentMarkdown'
import { useChatContextStore } from '../../../../src/stores/chat-context.store'
import { useSessionStore } from '../../../../src/stores/session.store'
import { useAttachedContextStore } from '../../../../src/stores/attached-context.store'
import {
  noAttachedContext,
  promptWithContext,
} from '../../../../src/components/agent/attached-context'
import { installElectronApi, pushedEvent } from '../../../../../test-support/src/electron-api'
import { useEnvironmentsStore } from '../../../../src/stores/environments.store'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { environmentSetupPrompt } from '../../../../src/components/agent/environment-setup-prompt'

/** A history reply as main sends it, every update stamped at 0. */
const replyOf = (data: AgentUpdate[]) => ({ data, at: data.map(() => 0) })
import {
  projectFixture,
  resetStore,
  terminalSessionOf,
  workspaceFixture,
} from '../../../../../test-support/src/renderer-stores'
import { FACTS, seedDesk } from '../home/desk-world'
import { fact } from '../sidebar/fixtures/facts'
import { sessionMessage } from '../../../../../core-shared/src/agents/session-message'

const ask: AgentPermissionAsk = {
  sessionId: 'agent-1',
  requestId: 'req-1',
  toolCallId: 'tool-1',
  toolCallMeta: null,
  title: 'Run tests',
  kind: 'execute',
  rawInput: { command: 'npm test' },
  options: [
    { optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
    { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
  ],
}

const questions: AgentQuestionsAsk = {
  sessionId: 'agent-1',
  requestId: 'req-2',
  message: 'Please answer the following questions.',
  fields: [
    {
      key: 'question_0',
      input: 'one',
      title: 'Database',
      description: 'Which database?',
      choices: [
        { value: 'Postgres', title: 'Postgres', description: 'Relational' },
        { value: 'Redis', title: 'Redis', description: null },
      ],
    },
    {
      key: 'question_1',
      input: 'many',
      title: 'Checks',
      description: 'Which checks?',
      choices: [
        { value: 'Lint', title: 'Lint', description: null },
        { value: 'Tests', title: 'Tests', description: null },
      ],
    },
    { key: 'question_1_custom', input: 'text', title: 'Other', description: null, choices: [] },
  ],
}

const text = (sessionUpdate: string, value: string): AgentUpdate => ({
  sessionUpdate,
  content: { type: 'text', text: value },
})

const updates =
  pushedEvent<[{ sessionId: string; update: AgentUpdate; position: number; at: number }]>()
const permissions =
  pushedEvent<[{ sessionId: string; ask: AgentPermissionAsk | AgentQuestionsAsk }]>()
const settled = pushedEvent<[{ sessionId: string; requestId: string }]>()
const ends = pushedEvent<[{ sessionId: string; exitCode: number | null }]>()

const agents = {
  history: vi.fn(),
  openAsks: vi.fn(),
  answer: vi.fn(),
  answerQuestions: vi.fn(),
  prompt: vi.fn(),
  cancel: vi.fn(),
  steer: vi.fn(),
  queueSet: vi.fn(),
  queueGet: vi.fn(),
  setBabysit: vi.fn(),
  babysitGet: vi.fn(),
  configGet: vi.fn(),
  foldersGet: vi.fn(),
}
const queues = pushedEvent<[{ sessionId: string; messages: QueuedMessage[] }]>()
const babysits =
  pushedEvent<[{ sessionId: string; cwd: string; on: boolean; status: string | null }]>()
const configs = pushedEvent<[{ sessionId: string; configOptions: never[] }]>()
const shell = { openExternal: vi.fn(async (_url: string) => ({ ok: true as const })) }
const readiness = vi.fn()

async function mountView(): Promise<void> {
  render(<AgentView sessionId="agent-1" />)
  await act(async () => {})
}

const agentsApi = {
  ...agents,
  onUpdate: updates.addListener,
  onPermission: permissions.addListener,
  onPermissionSettled: settled.addListener,
  onEnd: ends.addListener,
  onQueueChanged: queues.addListener,
  onBabysitChanged: babysits.addListener,
  onConfigChanged: configs.addListener,
  onFoldersChanged: pushedEvent<[never]>().addListener,
}

const box = (): HTMLTextAreaElement => screen.getByLabelText('Message the agent')
const find = (): HTMLInputElement => screen.getByLabelText('Find in the transcript')

beforeEach(() => {
  vi.clearAllMocks()
  installHighlights()
  agents.history.mockResolvedValue(replyOf([text('agent_message_chunk', 'Earlier reply')]))
  agents.openAsks.mockResolvedValue({ data: [] })
  agents.answer.mockResolvedValue({ data: true })
  agents.prompt.mockResolvedValue({ data: { stopReason: 'end_turn' } })
  agents.cancel.mockResolvedValue({ data: true })
  agents.steer.mockResolvedValue({ data: true })
  agents.queueSet.mockResolvedValue({ data: true })
  agents.queueGet.mockResolvedValue({ data: [] })
  agents.setBabysit.mockResolvedValue({ data: true })
  agents.babysitGet.mockResolvedValue({ data: { on: false, status: null } })
  agents.configGet.mockResolvedValue({ data: [] })
  agents.foldersGet.mockResolvedValue({ data: null })
  readiness.mockResolvedValue({ data: { state: 'no-spec', reason: 'No spec' } })
  installElectronApi({ shell, agents: agentsApi, environments: { readiness } })
  facts.list = []
  useAttachedContextStore.setState({ byTab: new Map(), sendRequests: new Map() })
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.setState({
    sessions: new Map([
      [
        'agent-1',
        terminalSessionOf({ id: 'agent-1', projectId: 'p1', surface: 'agent', cwd: '/r' }),
      ],
    ]),
  })
})

const recordUse = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/usage/record', () => ({ recordUse }))

const mermaid = vi.hoisted(() => ({ initialize: vi.fn(), render: vi.fn() }))
vi.mock('mermaid', () => ({ default: mermaid }))

const resumeSession = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('../../../../src/terminal/start-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  resumeSession,
}))

const facts = vi.hoisted(() => ({ list: [] as unknown[] }))
vi.mock('../../../../src/components/session/useSessionFacts', () => ({
  useSessionFacts: () => facts.list,
}))

describe('AgentView links of its work', () => {
  afterEach(() => {
    facts.list = []
  })

  it("shows the work's outputs as the task drawer's chips", async () => {
    seedDesk()
    facts.list = FACTS.map((f) => (f.sessionId === 'building' ? { ...f, sessionId: 'agent-1' } : f))
    render(<AgentView sessionId="agent-1" />)
    const links = await screen.findByRole('navigation', { name: 'Links of this work' })
    expect(
      within(links)
        .getAllByRole('button')
        .map((chip) => chip.textContent)
    ).toEqual(['#275 r · checks failing', 'Open in Linear'])
  })

  it('shows no links row for a session that belongs to no work', () => {
    render(<AgentView sessionId="agent-1" />)
    expect(screen.queryByRole('navigation', { name: 'Links of this work' })).toBeNull()
  })
})

describe('AgentView transcript', () => {
  it('shows the history, then a live update, in a polite log', async () => {
    await mountView()
    const log = screen.getByRole('log')
    expect(log.getAttribute('aria-live')).toBe('polite')
    expect(within(log).getByText('Earlier reply')).toBeTruthy()
    act(() =>
      updates.deliver({
        sessionId: 'agent-1',
        update: text('agent_message_chunk', ' More'),
        position: 1,
        at: 0,
      })
    )
    expect(within(log).getByText('Earlier reply More')).toBeTruthy()
  })

  it('ignores another session’s update', async () => {
    await mountView()
    act(() =>
      updates.deliver({
        sessionId: 'other',
        update: text('agent_message_chunk', 'Stray'),
        position: 1,
        at: 0,
      })
    )
    expect(screen.queryByText(/Stray/)).toBeNull()
  })
})

// Electron sends a push and an invoke reply down two pipes, so either can arrive first.
describe('AgentView transcript, whichever of a push and the history arrives first', () => {
  it('draws an update that arrives before the history once', async () => {
    let answer: (reply: { data: AgentUpdate[]; at: number[] }) => void = () => undefined
    agents.history.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    render(<AgentView sessionId="agent-1" />)
    const early = text('agent_message_chunk', 'Hello')
    act(() => updates.deliver({ sessionId: 'agent-1', update: early, position: 0, at: 0 }))
    // Main logs an update before it broadcasts it, so the history read after it holds it.
    await act(async () => answer(replyOf([early])))
    expect(within(screen.getByRole('log')).getByText('Hello')).toBeTruthy()
  })

  it('draws an update the history holds once, though it arrives after the history', async () => {
    const early = text('agent_message_chunk', 'Hello')
    agents.history.mockResolvedValue(replyOf([early]))
    await mountView()
    act(() => updates.deliver({ sessionId: 'agent-1', update: early, position: 0, at: 0 }))
    expect(within(screen.getByRole('log')).getByText('Hello')).toBeTruthy()
  })

  it('draws an update that arrives before a history that lacks it', async () => {
    let answer: (reply: { data: AgentUpdate[]; at: number[] }) => void = () => undefined
    agents.history.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    render(<AgentView sessionId="agent-1" />)
    const later = text('agent_message_chunk', ' there')
    act(() => updates.deliver({ sessionId: 'agent-1', update: later, position: 1, at: 0 }))
    await act(async () => answer(replyOf([text('agent_message_chunk', 'Hello')])))
    expect(within(screen.getByRole('log')).getByText('Hello there')).toBeTruthy()
  })
})

/** Unfolds the turn's changes card to its file rows. */
const openChanges = (): Promise<void> =>
  userEvent.click(screen.getByRole('button', { name: /files? changed/ }))

describe('AgentView diff header', () => {
  it('heads an edit diff with its path and its added and removed line counts', async () => {
    await mountView()
    act(() =>
      updates.deliver({
        sessionId: 'agent-1',
        update: editOf('old\nkept', 'new\nkept'),
        position: 1,
        at: 0,
      })
    )
    await openChanges()
    const diff = within(screen.getByRole('group', { name: 'src/a.ts' }))
    expect(diff.getByText('src/a.ts')).toBeTruthy()
    expect(diff.getByText('+1')).toBeTruthy()
    expect(diff.getByText('−1')).toBeTruthy()
  })

  it('folds the diff of a new file, so its summary shows until it is opened', async () => {
    await mountView()
    act(() =>
      updates.deliver({ sessionId: 'agent-1', update: editOf(null, 'a\nb'), position: 1, at: 0 })
    )
    await openChanges()
    const diff = screen.getByRole('group', { name: 'src/a.ts' }) as HTMLDetailsElement
    expect(diff.open).toBe(false)
    expect(within(diff).getByText('+2')).toBeTruthy()
  })
})

function editOf(oldText: string | null, newText: string): AgentUpdate {
  return {
    sessionUpdate: 'tool_call',
    toolCallId: 't1',
    title: 'Edit file',
    kind: 'edit',
    content: [{ type: 'diff', path: '/r/src/a.ts', oldText, newText }],
  }
}

describe('AgentView edit step row', () => {
  it('shows the lines its edit added and removed on its row', async () => {
    await mountView()
    act(() =>
      updates.deliver({
        sessionId: 'agent-1',
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 't1',
          title: 'Edit src/a.ts',
          kind: 'edit',
          status: 'completed',
          content: [{ type: 'diff', path: '/r/src/a.ts', oldText: 'a', newText: 'b\nc' }],
        },
        position: 1,
        at: 0,
      })
    )
    const row = within(screen.getByRole('group', { name: /^1 step/ }))
    expect(row.getByText('+2')).toBeTruthy()
    expect(row.getByText('−1')).toBeTruthy()
  })
})

describe('AgentView tool call labels', () => {
  it('shows a command the agent ran once, under the title "Ran"', async () => {
    await mountView()
    act(() =>
      updates.deliver({
        sessionId: 'agent-1',
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 't1',
          title: 'npm test',
          kind: 'execute',
          status: 'completed',
          rawInput: { command: 'npm test' },
        },
        position: 1,
        at: 0,
      })
    )
    const card = screen.getByRole('group', { name: 'Ran npm test' })
    expect(within(card).getByText('Ran')).toBeTruthy()
    expect(screen.getAllByText('npm test')).toHaveLength(1)
  })
})

describe('AgentView tool call output', () => {
  it('shows a failed tool call’s output without a click', async () => {
    await mountView()
    act(() =>
      updates.deliver({
        sessionId: 'agent-1',
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 't1',
          title: 'npm test',
          kind: 'execute',
          status: 'failed',
          rawInput: { command: 'npm test' },
          content: [{ type: 'content', content: { type: 'text', text: 'Error: boom' } }],
        },
        position: 1,
        at: 0,
      })
    )
    const card = screen.getByRole('group', { name: 'Ran npm test' })
    expect(within(card).getByText('failed')).toBeTruthy()
    expect(within(card).getByText('Error: boom')).toBeTruthy()
    expect(within(card).queryByRole('group')).toBeNull()
  })
})

describe('AgentView tool call with one-line outputs', () => {
  it('shows several one-line outputs as a list of items', async () => {
    const found = (name: string) => ({ type: 'content', content: { type: 'text', text: name } })
    await mountView()
    act(() =>
      updates.deliver({
        sessionId: 'agent-1',
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 't1',
          title: 'ToolSearch',
          kind: 'search',
          status: 'completed',
          content: [found('Tool: mcp__a__open'), found('Tool: mcp__a__close')],
        },
        position: 1,
        at: 0,
      })
    )
    await userEvent.click(screen.getByRole('button', { name: /ToolSearch/ }))
    const items = within(screen.getByRole('list', { name: 'Output' })).getAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Tool: mcp__a__open',
      'Tool: mcp__a__close',
    ])
  })
})

describe('AgentView command output', () => {
  it('shows a command that printed several short lines as output text, not as items', async () => {
    const printed = (line: string) => ({ type: 'content', content: { type: 'text', text: line } })
    await mountView()
    act(() =>
      updates.deliver({
        sessionId: 'agent-1',
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 't1',
          title: 'ls',
          kind: 'execute',
          status: 'completed',
          content: [printed('a.ts'), printed('b.ts')],
        },
        position: 1,
        at: 0,
      })
    )
    await userEvent.click(screen.getByRole('button', { name: /^ls/ }))
    expect(screen.queryByRole('list', { name: 'Output' })).toBeNull()
    expect(screen.getByText(/a\.ts\s+b\.ts/)).toBeTruthy()
  })
})

const readCall = (id: string, status = 'completed'): AgentUpdate => ({
  sessionUpdate: 'tool_call',
  toolCallId: id,
  title: 'Read',
  kind: 'read',
  status,
  rawInput: { file_path: `/r/${id}.ts` },
})

/** A turn of two reads with a note between them and a reply after: 2s of work, then 1s. */
const workedTurn = (secondStatus = 'completed', firstStatus = 'completed') => ({
  data: [
    text('user_message_chunk', 'Fix it'),
    readCall('a', firstStatus),
    text('agent_message_chunk', 'Looking closer'),
    readCall('b', secondStatus),
    text('agent_message_chunk', 'Fixed it'),
  ],
  at: [1_000, 2_000, 3_000, 3_500, 4_000],
})

/** The same turn while its second read still runs, before the reply. */
const runningTurn = (secondStatus = 'in_progress') => {
  const turn = workedTurn(secondStatus)
  return { data: turn.data.slice(0, 4), at: turn.at.slice(0, 4) }
}

const workRow = (label: string): HTMLDetailsElement => screen.getByRole('group', { name: label })

describe('AgentView turn prompt', () => {
  it('shows the sent prompt with no turn divider above it', async () => {
    agents.history.mockResolvedValue(
      replyOf([
        text('user_message_chunk', 'Fix it'),
        readCall('a'),
        text('user_message_chunk', 'Bye'),
      ])
    )
    await mountView()
    expect(within(screen.getByRole('log')).getByText('Fix it')).toBeTruthy()
    expect(screen.queryByText(/^Turn \d/)).toBeNull()
  })
})

describe('AgentView worked rows', () => {
  it('folds each run of tool calls into its own closed row, with its working time and count', async () => {
    agents.history.mockResolvedValue(workedTurn())
    await mountView()
    expect(workRow('1 step · 2s').open).toBe(false)
    expect(workRow('1 step · 1s').open).toBe(false)
  })

  it("keeps every one of the agent's messages in place, outside the rows", async () => {
    agents.history.mockResolvedValue(workedTurn())
    await mountView()
    for (const label of ['1 step · 2s', '1 step · 1s']) {
      expect(within(workRow(label)).queryByText(/Looking closer|Fixed it/)).toBeNull()
    }
    expect(within(screen.getByRole('log')).getByText('Looking closer')).toBeTruthy()
    expect(within(screen.getByRole('log')).getByText('Fixed it')).toBeTruthy()
  })

  it('shows no row for a turn without tool calls', async () => {
    agents.history.mockResolvedValue(
      replyOf([text('user_message_chunk', 'Hi'), text('agent_message_chunk', 'Hello')])
    )
    await mountView()
    expect(screen.queryByText(/step/)).toBeNull()
  })
})

describe('AgentView working rows during a turn', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  it('labels the running row with its step count and keeps it folded', async () => {
    agents.history.mockResolvedValue(runningTurn())
    await mountView()
    expect(workRow('1 step · 2s').open).toBe(false)
    expect(workRow('1 step').open).toBe(false)
  })
  it('counts opening the working row while the turn runs', async () => {
    agents.history.mockResolvedValue(runningTurn())
    await mountView()
    await userEvent.click(within(workRow('1 step')).getByText('1 step'))
    expect(recordUse).toHaveBeenCalledWith('core.agent.work-row.open', 'click', expect.anything())
  })

  it('keeps the working row folded after a failed tool call, while the agent can go on', async () => {
    agents.history.mockResolvedValue(runningTurn('failed'))
    await mountView()
    expect(workRow('1 step').open).toBe(false)
  })
})

describe('AgentView working rows as tool calls arrive', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  // A selection lives in the text it covers: drawn again elsewhere, the text loses it.
  it('leaves the message being read where it is when the next tool call starts', async () => {
    agents.history.mockResolvedValue(replyOf(workedTurn().data.slice(0, 3)))
    await mountView()
    const note = within(screen.getByRole('log')).getByText('Looking closer')
    act(() =>
      updates.deliver({ sessionId: 'agent-1', update: readCall('b'), position: 3, at: 3_500 })
    )
    expect(note.isConnected).toBe(true)
    expect(within(screen.getByRole('log')).getByText('Looking closer')).toBe(note)
  })

  it('keeps the working row open once clicked, as more tool calls arrive', async () => {
    agents.history.mockResolvedValue(runningTurn())
    await mountView()
    await userEvent.click(within(workRow('1 step')).getByText('1 step'))
    act(() =>
      updates.deliver({ sessionId: 'agent-1', update: readCall('c'), position: 4, at: 5_000 })
    )
    expect(workRow('2 steps').open).toBe(true)
  })
})

/** A turn that began with its prompt at 1s and is running at 4s, on a fake clock. */
const runningTurnAt4s = (): void => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(4_000)
  useSessionStore.getState().setAgentTurn('agent-1', true, 1_000)
}

const runningBar = () => within(screen.getByRole('group', { name: 'Agent status' }))
const noRunningBar = () => screen.queryByRole('group', { name: 'Agent status' })

describe('AgentView running bar', () => {
  beforeEach(runningTurnAt4s)
  afterEach(() => vi.useRealTimers())

  it('says Running, the current step, the step count and the time, outside the log', async () => {
    agents.history.mockResolvedValue(runningTurn())
    await mountView()
    expect(runningBar().getByText('Running')).toBeTruthy()
    expect(runningBar().getByText('Read b.ts')).toBeTruthy()
    expect(runningBar().getByText('2 steps')).toBeTruthy()
    expect(runningBar().getByText('3s')).toBeTruthy()
    expect(within(screen.getByRole('log')).queryByText('Running')).toBeNull()
  })

  it('shows the text of a running command', async () => {
    const command: AgentUpdate = {
      ...readCall('c', 'in_progress'),
      title: 'npm test',
      kind: 'execute',
      rawInput: { command: 'npm test', description: 'Run the tests' },
    }
    agents.history.mockResolvedValue({
      data: [text('user_message_chunk', 'Test it'), command],
      at: [1_000, 2_000],
    })
    await mountView()
    expect(runningBar().getByText('npm test')).toBeTruthy()
  })
})

describe('AgentView running bar as time passes', () => {
  beforeEach(runningTurnAt4s)
  afterEach(() => vi.useRealTimers())

  it('counts up every second', async () => {
    agents.history.mockResolvedValue(runningTurn())
    await mountView()
    await act(async () => vi.advanceTimersByTime(2_000))
    expect(runningBar().getByText('5s')).toBeTruthy()
  })

  it('shows before the first tool call, while the agent only thinks', async () => {
    agents.history.mockResolvedValue({ data: [text('user_message_chunk', 'Hi')], at: [1_000] })
    await mountView()
    expect(runningBar().getByText('Running')).toBeTruthy()
    expect(runningBar().queryByText(/step/)).toBeNull()
  })
})

describe('AgentView running bar, where it counts from', () => {
  beforeEach(runningTurnAt4s)
  afterEach(() => vi.useRealTimers())

  it('restarts at a message steered into the turn', async () => {
    const { data, at } = runningTurn()
    const steered = [text('user_message_chunk', 'Use b.ts'), readCall('c', 'in_progress')]
    agents.history.mockResolvedValue({ data: [...data, ...steered], at: [...at, 3_600, 3_800] })
    await mountView()
    expect(runningBar().getByText('1 step')).toBeTruthy()
    await act(async () => vi.advanceTimersByTime(3_600))
    expect(runningBar().getByText('3s')).toBeTruthy()
  })

  it('counts a turn the agent started on its own from its start, not from the old prompt', async () => {
    const { setAgentTurn } = useSessionStore.getState()
    setAgentTurn('agent-1', false, 4_000)
    vi.setSystemTime(600_000)
    setAgentTurn('agent-1', true, 600_000)
    const { data, at } = workedTurn()
    agents.history.mockResolvedValue({
      data: [...data, readCall('c', 'in_progress')],
      at: [...at, 601_000],
    })
    await mountView()
    await act(async () => vi.advanceTimersByTime(2_000))
    expect(runningBar().getByText('1 step')).toBeTruthy()
    expect(runningBar().getByText('2s')).toBeTruthy()
  })
})

describe('AgentView running bar when the agent goes quiet', () => {
  beforeEach(runningTurnAt4s)
  afterEach(() => vi.useRealTimers())

  it('still says Running, and for how long nothing arrived, after a minute', async () => {
    agents.history.mockResolvedValue(workedTurn())
    await mountView()
    expect(runningBar().queryByText(/quiet for/)).toBeNull()
    await act(async () => vi.advanceTimersByTime(120_000))
    expect(runningBar().getByText('Running')).toBeTruthy()
    expect(runningBar().getByRole('img', { name: 'Still working' })).toBeTruthy()
    expect(runningBar().getByText('quiet for 2m 0s')).toBeTruthy()
  })
})

describe('AgentView running bar, where the quiet time counts from', () => {
  beforeEach(runningTurnAt4s)
  afterEach(() => vi.useRealTimers())

  it('is not quiet at the start of a turn the agent starts long after its last update', async () => {
    const { setAgentTurn } = useSessionStore.getState()
    setAgentTurn('agent-1', false, 4_000)
    vi.setSystemTime(600_000)
    setAgentTurn('agent-1', true, 600_000)
    agents.history.mockResolvedValue(workedTurn())
    await mountView()
    expect(runningBar().queryByText(/quiet for/)).toBeNull()
  })

  it('is not quiet right after an ask that waited long is answered', async () => {
    agents.openAsks.mockResolvedValue({ data: [ask] })
    agents.history.mockResolvedValue(runningTurn())
    await mountView()
    await act(async () => vi.advanceTimersByTime(600_000))
    act(() => settled.deliver({ sessionId: 'agent-1', requestId: ask.requestId }))
    expect(runningBar().getByText('Running')).toBeTruthy()
    expect(runningBar().queryByText(/quiet for/)).toBeNull()
  })

  it('drops the quiet time when an update arrives', async () => {
    agents.history.mockResolvedValue(workedTurn())
    await mountView()
    await act(async () => vi.advanceTimersByTime(120_000))
    const at = Date.now()
    act(() => updates.deliver({ sessionId: 'agent-1', update: readCall('c'), position: 5, at }))
    expect(runningBar().queryByText(/quiet for/)).toBeNull()
  })
})

describe('AgentView without the running bar', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  it('leaves the place to an open ask', async () => {
    agents.openAsks.mockResolvedValue({ data: [ask] })
    agents.history.mockResolvedValue(runningTurn())
    await mountView()
    expect(noRunningBar()).toBeNull()
  })

  it('takes the bar away when the turn ends', async () => {
    agents.history.mockResolvedValue(workedTurn())
    await mountView()
    expect(noRunningBar()).toBeTruthy()
    act(() => useSessionStore.getState().setAgentTurn('agent-1', false))
    expect(noRunningBar()).toBeNull()
  })

  it('takes the bar away when the agent exits', async () => {
    agents.history.mockResolvedValue(runningTurn())
    await mountView()
    expect(noRunningBar()).toBeTruthy()
    act(() => ends.deliver({ sessionId: 'agent-1', exitCode: 1 }))
    expect(noRunningBar()).toBeNull()
  })
})

describe('AgentView worked rows after a turn', () => {
  it('opens the last row of a finished turn whose last tool call failed', async () => {
    agents.history.mockResolvedValue(workedTurn('failed'))
    await mountView()
    expect(workRow('1 step · 1s').open).toBe(true)
    expect(workRow('1 step · 2s').open).toBe(false)
  })

  it('keeps a finished turn folded when the agent went on after a failed tool call', async () => {
    agents.history.mockResolvedValue(workedTurn('completed', 'failed'))
    await mountView()
    expect(workRow('1 step · 2s').open).toBe(false)
  })

  it('opens the rows while find has a query, so a match inside them can show', async () => {
    const user = userEvent.setup()
    agents.history.mockResolvedValue(workedTurn())
    await mountView()
    await user.click(box())
    await user.keyboard('{Meta>}f{/Meta}')
    await user.type(find(), 'closer')
    expect(workRow('1 step · 2s').open).toBe(true)
  })
})

/** A turn that thinks for 2s, reads once and replies: 3s of work in all. */
const thoughtTurn = {
  data: [
    text('user_message_chunk', 'Fix it'),
    text('agent_thought_chunk', 'Where does the request enter?'),
    readCall('a'),
    text('agent_message_chunk', 'Fixed it'),
  ],
  at: [1_000, 3_000, 3_500, 4_000],
}

describe('AgentView fold line', () => {
  it('counts the steps, the time spent thinking and the time worked', async () => {
    agents.history.mockResolvedValue(thoughtTurn)
    await mountView()
    expect(workRow('1 step · thought for 2s · 3s').open).toBe(false)
  })

  it('folds a thought into the row, out of the replies', async () => {
    agents.history.mockResolvedValue(thoughtTurn)
    await mountView()
    const row = workRow('1 step · thought for 2s · 3s')
    expect(within(row).getByText('Where does the request enter?')).toBeTruthy()
  })
})

describe('AgentView turn state while the agent runs', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  it('says Needs you, not Running, while an ask waits on one of its steps', async () => {
    agents.openAsks.mockResolvedValue({ data: [{ ...ask, toolCallId: 'b' }] })
    agents.history.mockResolvedValue(runningTurn())
    await mountView()
    expect(screen.getByText('Needs you')).toBeTruthy()
    expect(screen.queryByText('Running')).toBeNull()
  })
})

describe('AgentView plan in the context rail', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  it('holds the plan as a checklist with how many of its items are done', async () => {
    const turn = runningTurn()
    const plan: AgentUpdate = {
      sessionUpdate: 'plan',
      entries: [
        { content: 'Find where requests enter', status: 'completed', priority: 'high' },
        { content: 'Write the limiter', status: 'in_progress', priority: 'high' },
      ],
    }
    agents.history.mockResolvedValue({ data: [...turn.data, plan], at: [...turn.at, 3_600] })
    await mountView()
    const rail = within(screen.getByRole('complementary', { name: 'About this chat' }))
    expect(rail.getByRole('list', { name: 'Plan' })).toBeTruthy()
    expect(rail.getByText('1 of 2 done')).toBeTruthy()
  })
})

describe('AgentView finished turn', () => {
  it('ends with how long the turn took', async () => {
    agents.history.mockResolvedValue(workedTurn())
    await mountView()
    expect(screen.getByText('Done in 3s')).toBeTruthy()
  })

  it('copies the reply', async () => {
    const user = userEvent.setup()
    agents.history.mockResolvedValue(workedTurn())
    await mountView()
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(await navigator.clipboard.readText()).toBe('Fixed it')
  })
})

describe('AgentView failed turn', () => {
  it('names the failed step and the time worked', async () => {
    agents.history.mockResolvedValue(workedTurn('failed'))
    await mountView()
    expect(screen.getByText('Failed')).toBeTruthy()
    expect(screen.getByText('Read b.ts failed · 3s')).toBeTruthy()
  })

  it('fills the box with a fix prompt for the failed step, and sends nothing', async () => {
    agents.history.mockResolvedValue(workedTurn('failed'))
    await mountView()
    await userEvent.click(screen.getByRole('button', { name: 'Ask the agent to fix it' }))
    expect(box().value).toContain('Read b.ts failed. Find the cause and fix it.')
    expect(agents.prompt).not.toHaveBeenCalled()
  })
})

const testRun = (output: string): AgentUpdate => ({
  sessionUpdate: 'tool_call',
  toolCallId: 'test-run',
  title: 'npm test',
  kind: 'execute',
  status: 'completed',
  content: [{ type: 'content', content: { type: 'text', text: output } }],
})

describe('AgentView step marks', () => {
  it('marks a step the agent has not reported on as running while the turn runs', async () => {
    useSessionStore.getState().setAgentTurn('agent-1', true)
    agents.history.mockResolvedValue(runningTurn('pending'))
    await mountView()
    expect(within(workRow('1 step')).getByText('now')).toBeTruthy()
    expect(screen.queryByText('waiting for you')).toBeNull()
  })

  it('marks a step the turn ended without as cancelled', async () => {
    agents.history.mockResolvedValue(workedTurn('completed', 'pending'))
    await mountView()
    expect(within(workRow('1 step · 2s')).getByText('cancelled')).toBeTruthy()
  })

  it("says a test run's result beside its check", async () => {
    agents.history.mockResolvedValue(
      replyOf([text('user_message_chunk', 'Test it'), testRun('Tests  2 passed (2)')])
    )
    await mountView()
    expect(screen.getByText('2 passed')).toBeTruthy()
  })
})

/** A live edit of `path` from "old" to `newText`, delivered as the update at `position`. */
const deliverEdit = (position: number, path: string, newText: string): void =>
  updates.deliver({
    sessionId: 'agent-1',
    update: {
      sessionUpdate: 'tool_call',
      toolCallId: `t${position}`,
      title: 'Edit file',
      content: [{ type: 'diff', path, oldText: 'old', newText }],
    },
    position,
    at: 0,
  })

/** A changes card's file rows, by their paths. */
const changedRows = (): string[] =>
  within(screen.getByRole('list', { name: 'Changed files' }))
    .getAllByRole('group')
    .map((row) => row.getAttribute('aria-label') ?? '')

/** Edits of /r/f1.ts to /r/f<count>.ts, one update each. */
const deliverEdits = (count: number): void =>
  act(() => {
    for (let i = 1; i <= count; i++) deliverEdit(i, `/r/f${i}.ts`, 'new')
  })

describe('AgentView changed in this turn, folded', () => {
  it('folds to one line: the file count, the line totals and the first two paths', async () => {
    await mountView()
    act(() => {
      deliverEdit(1, '/r/a.ts', 'b\nc')
      deliverEdit(2, '/r/b.ts', 'd')
      deliverEdit(3, '/r/c.ts', 'e')
    })
    const card = within(screen.getByRole('group', { name: 'Changed in this turn' }))
    const fold = card.getByRole('button', { name: /3 files changed/ })
    expect(fold.getAttribute('aria-expanded')).toBe('false')
    expect(fold.textContent).toBe('3 files changed+4−3a.ts, b.ts and 1 more')
    expect(card.queryByRole('list')).toBeNull()
  })

  it('shows no removed total when the turn removed no lines', async () => {
    await mountView()
    act(() =>
      updates.deliver({ sessionId: 'agent-1', update: editOf(null, 'a\nb'), position: 1, at: 0 })
    )
    const fold = screen.getByRole('button', { name: /1 file changed/ })
    expect(fold.textContent).toBe('1 file changed+2src/a.ts')
  })
})

describe('AgentView changed in this turn, opened', () => {
  it('opens to a row per file, each with its own folded diff, and none in the edit step', async () => {
    await mountView()
    act(() => {
      deliverEdit(1, '/r/a.ts', 'b\nc')
      deliverEdit(2, '/r/b.ts', 'd')
    })
    await openChanges()
    expect(changedRows()).toEqual(['a.ts', 'b.ts'])
    const row = screen.getByRole<HTMLDetailsElement>('group', { name: 'a.ts' })
    expect(row.open).toBe(false)
    expect(within(row).getByText('+2')).toBeTruthy()
    await userEvent.click(screen.getAllByRole('button', { name: /Edit file/ })[0])
    expect(screen.getAllByRole('group', { name: 'a.ts' })).toHaveLength(1)
  })
})

describe('AgentView changed in this turn, many files', () => {
  it('shows up to 8 files, then the rest behind Show more files', async () => {
    await mountView()
    deliverEdits(10)
    await openChanges()
    expect(changedRows()).toHaveLength(8)
    await userEvent.click(screen.getByRole('button', { name: 'Show 2 more files' }))
    expect(changedRows()).toHaveLength(10)
  })

  it('opens every file and its diff from Open all diffs', async () => {
    await mountView()
    deliverEdits(9)
    await userEvent.click(screen.getByRole('button', { name: 'Open all diffs' }))
    const rows = within(
      screen.getByRole('list', { name: 'Changed files' })
    ).getAllByRole<HTMLDetailsElement>('group')
    expect(rows.map((row) => row.open)).toEqual(Array(9).fill(true))
  })

  it('stays open as more updates arrive', async () => {
    await mountView()
    act(() => deliverEdit(1, '/r/a.ts', 'new'))
    await openChanges()
    act(() => deliverEdit(2, '/r/b.ts', 'new'))
    expect(changedRows()).toEqual(['a.ts', 'b.ts'])
  })
})

const newDevcontainer = (text: string): AgentUpdate => ({
  sessionUpdate: 'tool_call',
  toolCallId: 'spec',
  title: 'Write',
  kind: 'edit',
  content: [
    { type: 'diff', path: '/r/.devcontainer/devcontainer.json', oldText: null, newText: text },
  ],
})

describe('AgentView changed in this turn, a new devcontainer.json', () => {
  it('lists the fields the app reads from it, and marks the ones it ignores', async () => {
    await mountView()
    const file =
      '{ "build": { "dockerfile": "Dockerfile" }, "forwardPorts": [8000], "features": {} }'
    act(() =>
      updates.deliver({ sessionId: 'agent-1', update: newDevcontainer(file), position: 1, at: 0 })
    )
    await openChanges()
    const reads = within(screen.getByRole('list', { name: 'Fields the app reads' }))
    expect(reads.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'build',
      'forwardPorts',
      'features ignored',
    ])
  })
})

describe('AgentView changed in this turn, Open all diffs again', () => {
  it('opens a diff folded by hand again from a second Open all diffs', async () => {
    await mountView()
    deliverEdits(2)
    const openAll = () => userEvent.click(screen.getByRole('button', { name: 'Open all diffs' }))
    await openAll()
    const first = (): HTMLDetailsElement =>
      within(screen.getByRole('list', { name: 'Changed files' })).getAllByRole<HTMLDetailsElement>(
        'group'
      )[0]
    await userEvent.click(within(first()).getByText('f1.ts'))
    expect(first().open).toBe(false)
    await openAll()
    expect(first().open).toBe(true)
  })
})

const rail = () => within(screen.getByRole('complementary', { name: 'About this chat' }))

describe('AgentView context rail usage', () => {
  it('shows the context used and the cost from a usage update, and not in the composer', async () => {
    await mountView()
    act(() =>
      updates.deliver({
        sessionId: 'agent-1',
        update: {
          sessionUpdate: 'usage_update',
          used: 50,
          size: 200,
          cost: { amount: 0.5, currency: 'USD' },
        },
        position: 1,
        at: 0,
      })
    )
    expect(rail().getByText('25% used · $0.50')).toBeTruthy()
    const composer = screen.getByRole('group', { name: 'Message composer' })
    expect(within(composer).queryByText(/25%/)).toBeNull()
  })
})

describe('AgentView context rail files', () => {
  it('lists each file the session changed once, across its turns', async () => {
    await mountView()
    act(() => {
      deliverEdit(1, '/r/f1.ts', 'new')
      deliverEdit(2, '/r/f2.ts', 'new')
      updates.deliver({
        sessionId: 'agent-1',
        update: text('user_message_chunk', 'Again'),
        position: 3,
        at: 0,
      })
      deliverEdit(4, '/r/f1.ts', 'newer')
    })
    expect(rail().getByText('2 files')).toBeTruthy()
    const files = rail().getByRole('list', { name: 'Changed in this chat' })
    expect(
      within(files)
        .getAllByRole('listitem')
        .map((row) => row.textContent)
    ).toEqual(['f1.ts+2−2', 'f2.ts+1−1'])
  })
})

describe('AgentView context rail place', () => {
  afterEach(() => resetStore(useWorkspaceStore))

  it("names the tab's workspace and the branch its project is on", async () => {
    useWorkspaceStore.setState({
      workspaces: [workspaceFixture({ id: 'w1', name: 'api-gateway' })],
      projectsByWorkspaceId: new Map([
        ['w1', [projectFixture({ id: 'p1', workspaceId: 'w1', gitBranch: 'rate-limits' })]],
      ]),
    })
    await mountView()
    const worksIn = rail().getByRole('group', { name: 'Works in' })
    expect(worksIn.textContent).toBe('Works inapi-gatewayrate-limits')
  })
})

describe('AgentView permission asks', () => {
  it('shows an open ask with its command, answers it, and drops it when settled', async () => {
    const user = userEvent.setup()
    agents.openAsks.mockResolvedValue({ data: [ask] })
    await mountView()
    expect(screen.getByText('Run tests')).toBeTruthy()
    expect(screen.getByText('npm test')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Allow once' }))
    expect(agents.answer).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      requestId: 'req-1',
      optionId: 'allow',
    })
    act(() => settled.deliver({ sessionId: 'agent-1', requestId: 'req-1' }))
    expect(screen.queryByRole('button', { name: 'Allow once' })).toBeNull()
  })

  it('adds an ask that arrives live and ignores one for another session', async () => {
    await mountView()
    act(() => permissions.deliver({ sessionId: 'other', ask: { ...ask, sessionId: 'other' } }))
    expect(screen.queryByText('Run tests')).toBeNull()
    act(() => permissions.deliver({ sessionId: 'agent-1', ask }))
    expect(screen.getByRole('button', { name: 'Reject' })).toBeTruthy()
  })
})

describe('AgentView questions asks', () => {
  it('shows each question and sends the chosen answers', async () => {
    const user = userEvent.setup()
    await mountView()
    act(() => permissions.deliver({ sessionId: 'agent-1', ask: questions }))
    expect(screen.getByText('Please answer the following questions.')).toBeTruthy()
    expect(screen.getByText('Which database?')).toBeTruthy()
    await user.click(screen.getByRole('radio', { name: /Postgres/ }))
    await user.click(screen.getByRole('checkbox', { name: /Lint/ }))
    await user.click(screen.getByRole('checkbox', { name: /Tests/ }))
    await user.type(screen.getByRole('textbox', { name: 'Other' }), 'Types')
    await user.click(screen.getByRole('button', { name: /Send answers/ }))
    expect(agents.answerQuestions).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      requestId: 'req-2',
      content: {
        question_0: 'Postgres',
        question_1: ['Lint', 'Tests'],
        question_1_custom: 'Types',
      },
    })
  })
})

describe('AgentView questions skipped', () => {
  it('declines on Skip and drops the card once settled', async () => {
    const user = userEvent.setup()
    agents.openAsks.mockResolvedValue({ data: [questions] })
    await mountView()
    await user.click(screen.getByRole('button', { name: 'Skip' }))
    expect(agents.answerQuestions).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      requestId: 'req-2',
      content: null,
    })
    act(() => settled.deliver({ sessionId: 'agent-1', requestId: 'req-2' }))
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull()
  })
})

describe('AgentView prompt box', () => {
  it('sends on Enter and clears the box', async () => {
    const user = userEvent.setup()
    await mountView()
    await user.type(box(), 'Fix it')
    await user.keyboard('{Enter}')
    expect(agents.prompt).toHaveBeenCalledWith({ sessionId: 'agent-1', text: 'Fix it' })
    expect(box().value).toBe('')
  })

  it('counts a message sent to an idle agent as a send', async () => {
    const user = userEvent.setup()
    await mountView()
    await user.type(box(), 'Fix it')
    await user.keyboard('{Enter}')
    expect(recordUse).toHaveBeenCalledWith('core.agent.send', 'shortcut')
  })

  it('keeps Shift+Enter as a newline and sends nothing', async () => {
    const user = userEvent.setup()
    await mountView()
    await user.type(box(), 'Fix it')
    await user.keyboard('{Shift>}{Enter}{/Shift}')
    expect(agents.prompt).not.toHaveBeenCalled()
    expect(box().value).toBe('Fix it\n')
  })
})

const queueOf = (...texts: string[]) => ({
  sessionId: 'agent-1',
  messages: texts.map((text) => ({ text })),
})

describe('AgentView follow-up queue and steer', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  it('keeps the box enabled and queues on Enter during a turn', async () => {
    const user = userEvent.setup()
    await mountView()
    expect(box().disabled).toBe(false)
    await user.type(box(), 'Then lint')
    await user.keyboard('{Enter}')
    expect(agents.queueSet).toHaveBeenCalledWith(queueOf('Then lint'))
    expect(agents.prompt).not.toHaveBeenCalled()
    expect(box().value).toBe('')
    expect(recordUse).toHaveBeenCalledWith('core.agent.queue', 'shortcut')
  })

  it('steers on Cmd+Enter during a turn', async () => {
    const user = userEvent.setup()
    await mountView()
    await user.type(box(), 'Use vitest')
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    expect(agents.steer).toHaveBeenCalledWith({ sessionId: 'agent-1', text: 'Use vitest' })
    expect(agents.prompt).not.toHaveBeenCalled()
    expect(recordUse).toHaveBeenCalledWith('core.agent.steer', 'shortcut')
  })
})

describe('AgentView queue list', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  it('shows the queue from the main process, edits and removes items', async () => {
    const user = userEvent.setup()
    await mountView()
    act(() => queues.deliver(queueOf('one', 'two')))
    expect(screen.getByRole('list', { name: 'Sends after this turn' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Edit one' }))
    expect(box().value).toBe('one')
    expect(agents.queueSet).toHaveBeenLastCalledWith(queueOf('two'))
    await user.click(screen.getByRole('button', { name: 'Remove two' }))
    expect(agents.queueSet).toHaveBeenLastCalledWith({ sessionId: 'agent-1', messages: [] })
    expect(screen.queryByText(/send when this turn ends/)).toBeNull()
  })

  it('ignores another session’s queue', async () => {
    await mountView()
    act(() => queues.deliver({ sessionId: 'other', messages: [{ text: 'x' }] }))
    expect(screen.queryByText(/send when this turn ends/)).toBeNull()
  })

  it('Stop cancels the turn', async () => {
    const user = userEvent.setup()
    await mountView()
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(agents.cancel).toHaveBeenCalledWith({ sessionId: 'agent-1' })
  })
})

async function reply(body: string): Promise<HTMLElement> {
  agents.history.mockResolvedValue(
    replyOf([text('user_message_chunk', '# not a heading'), text('agent_message_chunk', body)])
  )
  await mountView()
  return screen.getByRole('log')
}

/** Mounts the view as one of the desk's sessions: `building` has a pull request, `asking` has none. */
async function mountAsDeskSession(deskSessionId: 'building' | 'asking'): Promise<void> {
  seedDesk()
  facts.list = FACTS.map((f) =>
    f.sessionId === deskSessionId ? { ...f, sessionId: 'agent-1' } : f
  )
  await mountView()
}

describe('AgentView Babysit PR without a pull request', () => {
  it('offers no Babysit PR when the work has no pull request', async () => {
    await mountAsDeskSession('asking')
    expect(screen.queryByRole('checkbox', { name: 'Babysit PR' })).toBeNull()
  })

  it('offers no Babysit PR for a session that belongs to no work', async () => {
    await mountView()
    expect(screen.queryByRole('checkbox', { name: 'Babysit PR' })).toBeNull()
  })
})

const babysitBox = () => screen.getByRole('checkbox', { name: 'Babysit PR' })

describe('AgentView Babysit PR', () => {
  const mountView = () => mountAsDeskSession('building')

  it('sits in the composer and asks main to turn Babysit on when pressed', async () => {
    await mountView()
    const composer = screen.getByRole('group', { name: 'Message composer' })
    await userEvent.click(within(composer).getByRole('checkbox', { name: 'Babysit PR' }))
    expect(agents.setBabysit).toHaveBeenCalledWith({ sessionId: 'agent-1', on: true })
  })

  it('shows the state main holds, and follows a change made in another window', async () => {
    agents.babysitGet.mockResolvedValue({ data: { on: true, status: null } })
    await mountView()
    expect(babysitBox().getAttribute('aria-checked')).toBe('true')
    act(() => babysits.deliver({ sessionId: 'agent-1', cwd: '/r', on: false, status: null }))
    expect(babysitBox().getAttribute('aria-checked')).toBe('false')
  })

  it('shows the status line an extension set, and clears it', async () => {
    await mountView()
    const change = { sessionId: 'agent-1', cwd: '/r', on: true }
    act(() => babysits.deliver({ ...change, status: 'Waiting on 3 checks' }))
    expect(screen.getByText('Waiting on 3 checks')).toBeTruthy()
    act(() => babysits.deliver({ ...change, status: null }))
    expect(screen.queryByText('Waiting on 3 checks')).toBeNull()
  })

  it('ignores another session’s Babysit change', async () => {
    await mountView()
    act(() => babysits.deliver({ sessionId: 'other', cwd: '/r', on: true, status: 'Stray' }))
    expect(babysitBox().getAttribute('aria-checked')).toBe('false')
    expect(screen.queryByText('Stray')).toBeNull()
  })
})

describe('AgentView rich replies', () => {
  it('renders both the agent reply and the user message as Markdown', async () => {
    const log = await reply('## Plan\n\n- one\n- two\n\n| Name | Value |\n| --- | --- |\n| a | 1 |')
    expect(within(log).getByRole('heading', { level: 2, name: 'Plan' })).toBeTruthy()
    expect(within(log).getAllByRole('listitem')).toHaveLength(2)
    expect(within(log).getAllByRole('cell')).toHaveLength(2)
    expect(within(log).getByRole('heading', { level: 1, name: 'not a heading' })).toBeTruthy()
  })

  it('opens a link through the shell, not the view', async () => {
    const log = await reply('[docs](https://example.com/docs)')
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    within(log).getByRole('link', { name: 'docs' }).dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(shell.openExternal).toHaveBeenCalledWith('https://example.com/docs')
  })
})

describe('AgentView raw HTML in replies', () => {
  it('renders raw HTML, sanitised, and loads no remote image', async () => {
    const log = await reply(
      [
        '<details><summary>Logs</summary>body</details>',
        '<table><tr><td>cell</td></tr></table>',
        '<script>window.__pwned = 1</script>',
        '<img src="https://x.example/p.png" onerror="window.__pwned = 2">',
        '<a href="javascript:alert(3)">bad</a>',
        '<iframe src="https://x.example"></iframe>',
      ].join('\n\n')
    )
    expect((await within(log).findByText('Logs')).tagName).toBe('SUMMARY')
    expect(within(log).getByRole('cell').textContent).toBe('cell')
    expect(log.innerHTML).not.toMatch(/<(script|iframe|img)\b/)
    expect(log.innerHTML).not.toContain('javascript:')
    expect(log.innerHTML).not.toContain('onerror')
    expect(log.textContent).not.toContain('__pwned')
  })
})

describe('AgentView mermaid diagrams', () => {
  it('draws a mermaid fence as a diagram, strictly', async () => {
    mermaid.render.mockResolvedValue({ svg: '<svg><text>Pie drawn</text></svg>' })
    const log = await reply('```mermaid\npie\n  "A": 1\n```')
    expect(await within(log).findByText('Pie drawn')).toBeTruthy()
    expect(mermaid.render).toHaveBeenCalledWith(expect.any(String), 'pie\n  "A": 1')
    expect(mermaid.initialize).toHaveBeenCalledWith(
      expect.objectContaining({ securityLevel: 'strict', startOnLoad: false })
    )
  })

  it('shows a mermaid fence that does not parse as code with the error', async () => {
    mermaid.render.mockRejectedValue(new Error('Parse error on line 1'))
    const log = await reply('```mermaid\nnot a diagram\n```')
    expect(await within(log).findByText(/diagram could not be drawn/i)).toBeTruthy()
    expect(within(log).getByText(/Parse error on line 1/)).toBeTruthy()
    expect(within(log).getByText('not a diagram').tagName).toBe('CODE')
  })
})

describe('AgentView mermaid diagrams fetch nothing', () => {
  it('drops init directives and every remote url() from a drawn diagram', async () => {
    const evil = 'url(https://evil.example/t.png)'
    mermaid.render.mockResolvedValue({
      svg: `<svg><style>@import url(https://evil.example/a.css); div{background:${evil}}</style><g style="fill:${evil}"><text>Drawn</text></g><path fill="url(#grad)"/></svg>`,
    })
    const log = await reply('```mermaid\n%%{init: {"themeCSS": "x"}}%%\npie\n  "A": 1\n```')
    expect(await within(log).findByText('Drawn')).toBeTruthy()
    expect(mermaid.render).toHaveBeenCalledWith(expect.any(String), 'pie\n  "A": 1')
    expect(log.innerHTML).not.toContain('evil.example')
    expect(log.innerHTML).toContain('url(#grad)')
  })
})

describe('AgentView mermaid diagrams while a reply streams', () => {
  it('draws once the fence stops changing, not on every chunk', async () => {
    vi.useFakeTimers()
    try {
      mermaid.render.mockResolvedValue({ svg: '<svg><text>Done</text></svg>' })
      const view = render(<AgentMarkdown text={'```mermaid\npie\n'} />)
      view.rerender(<AgentMarkdown text={'```mermaid\npie\n  "A"'} />)
      view.rerender(<AgentMarkdown text={'```mermaid\npie\n  "A": 1\n```'} />)
      await act(async () => vi.advanceTimersByTimeAsync(300))
      expect(mermaid.render.mock.calls.map(([, code]) => code)).toEqual(['pie\n  "A": 1'])
    } finally {
      vi.useRealTimers()
    }
  })
})

/** A reply with three "alpha"s (plain, bold, in a fence), then a prompt "ALPHA"; find opened
 *  with Cmd+F from the prompt box. */
async function openFind() {
  const user = userEvent.setup()
  agents.history.mockResolvedValue(
    replyOf([
      text('agent_message_chunk', 'Alpha **alpha** beta\n\n```\nalpha code\n```'),
      text('user_message_chunk', 'ALPHA'),
    ])
  )
  await mountView()
  await user.click(box())
  await user.keyboard('{Meta>}f{/Meta}')
  return user
}

/** A minimal CSS Custom Highlight API, which jsdom lacks; the config unstubs it after each test. */
function installHighlights(): Map<string, Set<Range>> {
  const highlights = new Map<string, Set<Range>>()
  vi.stubGlobal(
    'Highlight',
    class extends Set<Range> {
      constructor(...ranges: Range[]) {
        super(ranges)
      }
    }
  )
  vi.stubGlobal('CSS', { highlights })
  return highlights
}

const rangesOf = (highlights: Map<string, Set<Range>>, name: string): Range[] => [
  ...(highlights.get(name) ?? []),
]

describe('AgentView find counts', () => {
  it('counts the matches in the rendered text of replies and prompts', async () => {
    installHighlights()
    const user = await openFind()
    await user.type(find(), 'alpha')
    expect(screen.getByText('1 of 4')).toBeTruthy()
  })

  it('says 0 of 0 when nothing matches', async () => {
    const user = await openFind()
    await user.type(find(), 'zzz')
    expect(screen.getByText('0 of 0')).toBeTruthy()
  })

  it('marks the current match on its own and the other matches together', async () => {
    const highlights = installHighlights()
    const user = await openFind()
    await user.type(find(), 'alpha')
    expect(rangesOf(highlights, 'agent-find-current').map(String)).toEqual(['Alpha'])
    expect(rangesOf(highlights, 'agent-find').map(String)).toEqual(['alpha', 'alpha', 'ALPHA'])
  })
})

/** Whether the one current match lies inside `element`. */
const holdsCurrentMatch = (highlights: Map<string, Set<Range>>, element: HTMLElement): boolean =>
  element.contains(rangesOf(highlights, 'agent-find-current')[0]?.startContainer ?? null)

describe('AgentView find moves', () => {
  it('moves the current match back and forth through bold text, a fence and a prompt, wrapping', async () => {
    const highlights = installHighlights()
    const user = await openFind()
    await user.type(find(), 'alpha')
    const log = within(screen.getByRole('log'))
    await user.keyboard('{Shift>}{Enter}{/Shift}')
    expect(screen.getByText('4 of 4')).toBeTruthy()
    expect(holdsCurrentMatch(highlights, log.getByText('ALPHA'))).toBe(true)
    await user.keyboard('{Enter}{Enter}')
    expect(holdsCurrentMatch(highlights, log.getByText('alpha', { selector: 'strong' }))).toBe(true)
    await user.keyboard('{Enter}')
    expect(screen.getByText('3 of 4')).toBeTruthy()
    expect(holdsCurrentMatch(highlights, log.getByText('alpha code'))).toBe(true)
  })
})

describe('AgentView find closes', () => {
  it('clears the marks and closes on Escape', async () => {
    const highlights = installHighlights()
    const user = await openFind()
    await user.type(find(), 'alpha')
    await user.keyboard('{Escape}')
    expect(screen.queryByLabelText('Find in the transcript')).toBeNull()
    expect([...highlights.keys()]).toEqual([])
    expect(recordUse).toHaveBeenCalledWith('core.agent.find', 'shortcut')
  })
})

describe('AgentView find after the log redraws', () => {
  it('marks the text that shows after a message switches to its source', async () => {
    const highlights = installHighlights()
    const user = await openFind()
    await user.type(find(), 'alpha')
    const replySource = within(screen.getByRole('log')).getByRole('button', { name: 'Markdown' })
    await user.click(replySource)
    const marked = [
      ...rangesOf(highlights, 'agent-find-current'),
      ...rangesOf(highlights, 'agent-find'),
    ]
    expect(marked.map(String)).toEqual(['Alpha', 'alpha', 'alpha', 'ALPHA'])
    expect(marked.every((range) => range.startContainer.isConnected)).toBe(true)
  })
})

/** Opens find from the prompt box of the `nth` view on screen and types `query`. */
async function findIn(nth: number, query: string) {
  const user = userEvent.setup()
  await user.click(screen.getAllByLabelText('Message the agent')[nth])
  await user.keyboard('{Meta>}f{/Meta}')
  await user.type(screen.getAllByLabelText('Find in the transcript')[nth], query)
  return user
}

async function findInReply(markdown: string, query: string) {
  const highlights = installHighlights()
  agents.history.mockResolvedValue(replyOf([text('agent_message_chunk', markdown)]))
  await mountView()
  const user = await findIn(0, query)
  return { highlights, user }
}

describe('AgentView find text that formatting splits', () => {
  it('marks a match after a letter whose lower case is longer', async () => {
    const { highlights } = await findInReply('İstanbul alpha', 'alpha')
    expect(screen.getByText('1 of 1')).toBeTruthy()
    expect(rangesOf(highlights, 'agent-find-current').map(String)).toEqual(['alpha'])
  })

  it('finds a word split by bold, and words split across paragraphs', async () => {
    const { highlights, user } = await findInReply('**al**pha\n\none two\n\nthree', 'alpha')
    expect(rangesOf(highlights, 'agent-find-current').map(String)).toEqual(['alpha'])
    await user.clear(find())
    await user.type(find(), 'two three')
    expect(screen.getByText('1 of 1')).toBeTruthy()
  })
})

describe('AgentView find when the count changes', () => {
  it('keeps the current match within the count when a redraw drops matches', async () => {
    const { highlights, user } = await findInReply('x \\*\\* y **bold**', 'zz')
    const source = within(screen.getByRole('log')).getByRole('button', { name: 'Markdown' })
    await user.click(source)
    await user.clear(find())
    await user.type(find(), '**')
    await user.keyboard('{Enter}')
    expect(screen.getByText('2 of 2')).toBeTruthy()
    await user.click(source)
    expect(screen.getByText('1 of 1')).toBeTruthy()
    expect(rangesOf(highlights, 'agent-find-current').map(String)).toEqual(['**'])
  })
})

describe('AgentView find in two views', () => {
  it('keeps one view marked while the other finds and closes', async () => {
    const highlights = installHighlights()
    agents.history.mockResolvedValue(replyOf([text('agent_message_chunk', 'alpha beta')]))
    await mountView()
    await mountView()
    await findIn(0, 'alpha')
    const user = await findIn(1, 'beta')
    expect(rangesOf(highlights, 'agent-find-current').map(String)).toEqual(['alpha', 'beta'])
    await user.keyboard('{Escape}')
    expect(rangesOf(highlights, 'agent-find-current').map(String)).toEqual(['alpha'])
  })
})

describe('AgentView find over rendered replies', () => {
  it('keeps a reply rendered as Markdown while find has a query', async () => {
    const user = userEvent.setup()
    const log = await reply('## Plan\n\n| Name | Value |\n| --- | --- |\n| a | 1 |')
    await user.click(box())
    await user.keyboard('{Meta>}f{/Meta}')
    await user.type(find(), 'plan')
    expect(screen.getByText('1 of 1')).toBeTruthy()
    expect(within(log).getByRole('heading', { level: 2, name: 'Plan' })).toBeTruthy()
    expect(within(log).getAllByRole('cell')).toHaveLength(2)
  })
})

describe('AgentView message from another session', () => {
  it('draws what the session wrote as Markdown and names the session, without the tag around it', async () => {
    const sent = sessionMessage('Do **both**:\n\n- write it', {
      title: 'Scratch 2',
      sessionId: 's-2',
    })
    agents.history.mockResolvedValue(replyOf([text('user_message_chunk', sent)]))
    await mountView()
    const log = screen.getByRole('log')
    expect(within(log).getByText('both').tagName).toBe('STRONG')
    expect(within(log).getByText('write it').tagName).toBe('LI')
    const chips = within(log).getByRole('list', { name: 'Sent with this message' })
    expect(within(chips).getByText('Scratch 2')).toBeTruthy()
    expect(log.textContent).not.toMatch(/session_message|Work from another/)
  })
})

describe('AgentView Markdown source', () => {
  it('gives each finished turn one source toggle, on its last line', async () => {
    agents.history.mockResolvedValue(
      replyOf([
        text('user_message_chunk', 'Fix it'),
        text('agent_message_chunk', 'Done'),
        text('user_message_chunk', 'Thanks'),
        text('agent_message_chunk', 'Any time'),
      ])
    )
    await mountView()
    const log = screen.getByRole('log')
    expect(within(log).getAllByRole('button', { name: 'Markdown' })).toHaveLength(2)
  })

  it('shows one reply as its raw text while its toggle is pressed, and as Markdown again after', async () => {
    const user = userEvent.setup()
    const log = await reply('## Plan\n\n- one')
    const replyToggle = within(log).getByRole('button', { name: 'Markdown' })
    await user.click(replyToggle)
    expect(replyToggle.getAttribute('aria-pressed')).toBe('true')
    expect(within(log).getByText('## Plan - one')).toBeTruthy()
    expect(within(log).queryByRole('heading', { level: 2 })).toBeNull()
    expect(within(log).getByRole('heading', { level: 1, name: 'not a heading' })).toBeTruthy()
    await user.click(replyToggle)
    expect(within(log).getByRole('heading', { level: 2, name: 'Plan' })).toBeTruthy()
  })
})

describe('AgentView code blocks', () => {
  it('draws a fence with a language as a highlighted block with a Copy button', async () => {
    const log = await reply('```ts\nconst a = 1\n```')
    expect(await within(log).findByText('const', { selector: '.hljs-keyword' })).toBeTruthy()
    expect(within(log).getByRole('button', { name: 'Copy code' })).toBeTruthy()
  })

  it('draws a fence with no language as a block with a Copy button', async () => {
    const log = await reply('```\nplain words\n```')
    expect(within(log).getByText('plain words').tagName).toBe('CODE')
    expect(within(log).getByRole('button', { name: 'Copy code' })).toBeTruthy()
  })
})

describe('AgentView reply while it streams', () => {
  it('draws each partial table and fence, then the finished fence highlighted', async () => {
    const view = render(<AgentMarkdown text="| a |" />)
    view.rerender(<AgentMarkdown text={'| a |\n| -'} />)
    view.rerender(<AgentMarkdown text={'```ts\nconst'} />)
    view.rerender(<AgentMarkdown text={'```ts\nconst a = 1\n```'} />)
    expect(await screen.findByText('const', { selector: '.hljs-keyword' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy()
  })
})

const planOf = (content: string): AgentUpdate => ({
  sessionUpdate: 'plan',
  entries: [{ content, status: 'pending', priority: 'high' }],
})

describe('AgentView plan', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  it('renders inline Markdown in each plan item', async () => {
    agents.history.mockResolvedValue(
      replyOf([text('user_message_chunk', 'Ship it'), planOf('Run `npm test`, then **ship**')])
    )
    await mountView()
    const plan = screen.getByRole('list', { name: 'Plan' })
    expect(within(plan).getByText('npm test').tagName).toBe('CODE')
    expect(within(plan).getByText('ship').tagName).toBe('STRONG')
  })
})

describe('AgentView images', () => {
  const png = (name: string, size = 10): File => {
    const file = new File(['x'], name, { type: 'image/png' })
    Object.defineProperty(file, 'size', { value: size })
    return file
  }
  // applyAccept off: a file dialog can still hand over a file outside `accept`
  const attach = (file: File): Promise<void> =>
    userEvent
      .setup({ applyAccept: false })
      .upload(screen.getByLabelText('Attach files', { selector: 'input' }), file)

  it('sends an attached image with the next prompt', async () => {
    const user = userEvent.setup()
    await mountView()
    await attach(png('shot.png'))
    expect(await screen.findByRole('button', { name: 'Remove shot.png' })).toBeTruthy()
    await user.type(box(), 'Look')
    await user.keyboard('{Enter}')
    expect(agents.prompt).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      text: 'Look',
      images: [{ mimeType: 'image/png', data: btoa('x') }],
    })
    expect(screen.queryByRole('button', { name: 'Remove shot.png' })).toBeNull()
  })
})

const screenshot = { mimeType: 'image/png', data: btoa('x') }

const sentImage = (data: string): AgentUpdate => ({
  sessionUpdate: 'user_message_chunk',
  content: { type: 'image', mimeType: 'image/png', data: btoa(data) },
})

/** A sent message that carried two screenshots. */
const sentWithImages = replyOf([
  text('user_message_chunk', 'Match these mockups'),
  sentImage('first'),
  sentImage('second'),
])

const viewer = (): HTMLElement => screen.getByRole('dialog', { name: 'Sent image' })
const shownImage = (): string | null => within(viewer()).getByRole('img').getAttribute('src')

describe('AgentView sent images', () => {
  it('shows the images sent with a message as thumbnails above its bubble', async () => {
    agents.history.mockResolvedValue(sentWithImages)
    await mountView()
    const thumbs = screen.getByRole('list', { name: 'Images sent with this message' })
    expect(
      within(thumbs)
        .getAllByRole('img')
        .map((img) => img.getAttribute('src'))
    ).toEqual([`data:image/png;base64,${btoa('first')}`, `data:image/png;base64,${btoa('second')}`])
  })

  it('opens a thumbnail full size, and the arrow keys move to the next image', async () => {
    const user = userEvent.setup()
    agents.history.mockResolvedValue(sentWithImages)
    await mountView()
    await user.click(screen.getByRole('button', { name: 'Open image 1 of 2' }))
    expect(within(viewer()).getByText('Image 1 of 2 · sent with your message')).toBeTruthy()
    expect(shownImage()).toBe(`data:image/png;base64,${btoa('first')}`)
    expect(within(viewer()).getByRole('button', { name: 'Copy image' }).matches(':focus')).toBe(
      true
    )
    await user.keyboard('{ArrowRight}')
    expect(shownImage()).toBe(`data:image/png;base64,${btoa('second')}`)
    await user.keyboard('{ArrowLeft}')
    expect(shownImage()).toBe(`data:image/png;base64,${btoa('first')}`)
  })
})

describe('AgentView sent image viewer', () => {
  it('closes the full-size image on Esc', async () => {
    const user = userEvent.setup()
    agents.history.mockResolvedValue(sentWithImages)
    await mountView()
    await user.click(screen.getByRole('button', { name: 'Open image 2 of 2' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Sent image' })).toBeNull()
  })

  it('copies the shown image to the clipboard as a PNG', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'ClipboardItem',
      class {
        constructor(readonly items: Record<string, Blob>) {}
        get types() {
          return Object.keys(this.items)
        }
        getType = async (type: string) => this.items[type]
      }
    )
    agents.history.mockResolvedValue(sentWithImages)
    await mountView()
    await user.click(screen.getByRole('button', { name: 'Open image 2 of 2' }))
    await user.click(within(viewer()).getByRole('button', { name: 'Copy image' }))
    const [item] = await navigator.clipboard.read()
    expect(await (await item.getType('image/png')).text()).toBe('second')
  })
})
const attachShot = async (): Promise<void> => {
  const file = new File(['x'], 'shot.png', { type: 'image/png' })
  await userEvent.setup().upload(screen.getByLabelText('Attach files', { selector: 'input' }), file)
  expect(await screen.findByRole('button', { name: 'Remove shot.png' })).toBeTruthy()
}

describe('AgentView queued image', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  it('queues the attached image with the text on Enter', async () => {
    const user = userEvent.setup()
    await mountView()
    await attachShot()
    await user.type(box(), 'Fix this UI')
    await user.keyboard('{Enter}')
    expect(agents.queueSet).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      messages: [{ text: 'Fix this UI', images: [screenshot] }],
    })
    expect(screen.queryByRole('button', { name: 'Remove shot.png' })).toBeNull()
  })
})

describe('AgentView steered image', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  it('steers with the attached image', async () => {
    const user = userEvent.setup()
    await mountView()
    await attachShot()
    await user.type(box(), 'Fix this UI')
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    expect(agents.steer).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      text: 'Fix this UI',
      images: [screenshot],
    })
    expect(screen.queryByRole('button', { name: 'Remove shot.png' })).toBeNull()
  })
})

describe('AgentView editing a queued image', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  it('puts a queued image back in the composer when its message is edited', async () => {
    const user = userEvent.setup()
    await mountView()
    act(() =>
      queues.deliver({
        sessionId: 'agent-1',
        messages: [{ text: 'Fix this UI', images: [screenshot] }],
      })
    )
    expect(screen.getByText('Fix this UI · 1 attached')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Edit Fix this UI' }))
    expect(box().value).toBe('Fix this UI')
    expect(screen.getByRole('button', { name: 'Remove Image 1' })).toBeTruthy()
  })
})

describe('AgentView image limits', () => {
  const png = (name: string, size = 10): File => {
    const file = new File(['x'], name, { type: 'image/png' })
    Object.defineProperty(file, 'size', { value: size })
    return file
  }
  // applyAccept off: a file dialog can still hand over a file outside `accept`
  const attach = (file: File): Promise<void> =>
    userEvent
      .setup({ applyAccept: false })
      .upload(screen.getByLabelText('Attach files', { selector: 'input' }), file)

  it('removes a thumbnail', async () => {
    const user = userEvent.setup()
    await mountView()
    await attach(png('shot.png'))
    await screen.findByRole('button', { name: 'Remove shot.png' })
    await user.click(screen.getByRole('button', { name: 'Remove shot.png' }))
    expect(screen.queryByRole('button', { name: 'Remove shot.png' })).toBeNull()
  })
})

describe('AgentView an image that is not a tile', () => {
  const imageFile = (name: string, type: string, size: number): File => {
    const file = new File(['x'], name, { type })
    Object.defineProperty(file, 'size', { value: size })
    return file
  }
  const attach = (file: File): Promise<void> =>
    userEvent.setup().upload(screen.getByLabelText('Attach files', { selector: 'input' }), file)

  it('attaches an image over 5 MB as a file chip, with no tile and no alert', async () => {
    await mountView()
    installElectronApi({
      shell,
      agents: agentsApi,
      environments: { readiness },
      getFilePath: () => '/Users/me/big.png',
    })
    await attach(imageFile('big.png', 'image/png', 6 * 1024 * 1024))
    expect(await screen.findByRole('button', { name: 'Remove big.png' })).toBeTruthy()
    expect(screen.queryByRole('img', { name: 'big.png' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('attaches an image of an unsupported type as a file chip', async () => {
    await mountView()
    await attach(imageFile('a.bmp', 'image/bmp', 1))
    expect(await screen.findByRole('button', { name: 'Remove a.bmp' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('AgentView exit card', () => {
  it('puts a card naming the exit code in the composer’s place', async () => {
    await mountView()
    act(() => ends.deliver({ sessionId: 'agent-1', exitCode: 1 }))
    expect(screen.getByText('The agent exited with code 1')).toBeTruthy()
    expect(
      screen.getByText('Its conversation is saved. Resume picks up where it stopped.')
    ).toBeTruthy()
    expect(screen.queryByLabelText('Message the agent')).toBeNull()
  })

  it('says only that the agent exited when it gave no code', async () => {
    await mountView()
    act(() => ends.deliver({ sessionId: 'agent-1', exitCode: null }))
    expect(screen.getByText('The agent exited')).toBeTruthy()
  })

  it('copies the transcript', async () => {
    const user = userEvent.setup()
    agents.history.mockResolvedValue(workedTurn())
    await mountView()
    act(() => ends.deliver({ sessionId: 'agent-1', exitCode: 0 }))
    await user.click(screen.getByRole('button', { name: 'Copy transcript' }))
    const copied = await navigator.clipboard.readText()
    expect(copied).toContain('Fix it')
    expect(copied).toContain('Fixed it')
  })
})

/** This tab's session, stopped with a conversation an agent tab can resume. */
const exitedClaude = fact({
  sessionId: 'agent-1',
  name: 'Claude',
  state: 'exited',
  resumable: true,
  agent: {
    agentId: 'claude',
    transport: 'acp',
    sessionId: 'c-1',
    transcriptPath: '/t/c-1.jsonl',
    cwd: '/r',
    branch: null,
    capturedAt: '2026-12-12T10:00:00.000Z',
  },
})

describe('AgentView exit card Resume', () => {
  afterEach(() => {
    facts.list = []
  })

  it('resumes the conversation', async () => {
    const user = userEvent.setup()
    facts.list = [exitedClaude]
    await mountView()
    act(() => ends.deliver({ sessionId: 'agent-1', exitCode: 1 }))
    await user.click(screen.getByRole('button', { name: 'Resume Claude' }))
    expect(resumeSession).toHaveBeenCalledWith(exitedClaude)
  })
})

const quote = 'only on network errors and 5xx responses'
const sentWithContext = promptWithContext('Use the same backoff', {
  ...noAttachedContext,
  sessions: [
    {
      sessionId: 'login',
      title: 'Fix the login test',
      branch: null,
      source: { kind: 'transcript', agentId: 'claude', path: '/t/login.jsonl' },
    },
  ],
  citations: [{ entryIndex: 0, quote, comment: 'Also retry on 429' }],
  files: [
    {
      name: 'package.json',
      type: 'application/json',
      size: 20,
      source: { kind: 'text', text: '{"name":"terminator"}' },
    },
  ],
})

function seedSentWithContext(): void {
  agents.history.mockResolvedValue(
    replyOf([
      text('agent_message_chunk', `It retries ${quote}.`),
      text('user_message_chunk', sentWithContext),
    ])
  )
}

describe('AgentView sent message with attached context', () => {
  beforeEach(seedSentWithContext)

  it('shows only the typed text, with the attached items as chips under it', async () => {
    await mountView()
    const log = screen.getByRole('log')
    expect(within(log).getByText('Use the same backoff')).toBeTruthy()
    expect(log.textContent).not.toContain('<citations>')
    expect(log.textContent).not.toContain('<files>')
    expect(within(log).getByText('package.json')).toBeTruthy()
    expect(within(log).getByText('file')).toBeTruthy()
    expect(within(log).getByText('Fix the login test')).toBeTruthy()
    expect(within(log).queryByRole('button', { name: /Remove/ })).toBeNull()
  })
})

describe('AgentView citation chip in a sent message', () => {
  beforeEach(seedSentWithContext)

  it('opens find on the quote when a citation chip is clicked', async () => {
    const user = userEvent.setup()
    await mountView()
    const log = screen.getByRole('log')
    await user.click(within(log).getByRole('button', { name: /only on network errors/ }))
    const find = screen.getByLabelText<HTMLInputElement>('Find in the transcript')
    expect(find.value).toBe(quote)
    expect(screen.getByText('1 of 1')).toBeTruthy()
    expect(recordUse).toHaveBeenCalledWith('core.agent.cite-source', 'click')
  })
})

/** A permission ask with the options the Claude adapter sends for a command. */
const commandAsk: AgentPermissionAsk = {
  ...ask,
  toolCallId: 'b',
  options: [
    { optionId: 'allow-once', name: 'Yes', kind: 'allow_once' },
    {
      optionId: 'allow-with-updates',
      name: "Yes, and don't ask again for npm test:*",
      kind: 'allow_always',
    },
    { optionId: 'reject', name: 'No', kind: 'reject_once' },
  ],
}

const answered = (optionId: string) => ({ sessionId: 'agent-1', requestId: 'req-1', optionId })

describe('AgentView ask dock', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  it('docks the ask between the transcript and the composer', async () => {
    agents.openAsks.mockResolvedValue({ data: [commandAsk] })
    agents.history.mockResolvedValue(runningTurn())
    await mountView()
    const dock = screen.getByRole('group', { name: 'Run tests' })
    const log = screen.getByRole('log')
    const composer = screen.getByRole('group', { name: 'Message composer' })
    expect(log.compareDocumentPosition(dock) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(dock.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(log).queryByRole('group', { name: 'Run tests' })).toBeNull()
  })

  it('marks the step the ask is about as waiting for you, in an open row', async () => {
    agents.openAsks.mockResolvedValue({ data: [commandAsk] })
    agents.history.mockResolvedValue(runningTurn())
    await mountView()
    expect(workRow('1 step').open).toBe(true)
    const step = screen.getByRole('group', { name: 'Read b.ts' })
    expect(within(step).getByText('waiting for you')).toBeTruthy()
  })

  it('asks for another instruction in the box while the ask waits', async () => {
    agents.openAsks.mockResolvedValue({ data: [commandAsk] })
    agents.history.mockResolvedValue(runningTurn())
    await mountView()
    expect(box().placeholder).toBe('Or tell the agent what to do instead')
  })
})

describe('AgentView ask dock keys', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  it('takes focus when it arrives over an empty box, and allows once on Enter', async () => {
    const user = userEvent.setup()
    agents.openAsks.mockResolvedValue({ data: [commandAsk] })
    await mountView()
    expect(screen.getByRole('group', { name: 'Run tests' }).matches(':focus')).toBe(true)
    await user.keyboard('{Enter}')
    expect(agents.answer).toHaveBeenCalledWith(answered('allow-once'))
  })

  it('rejects on Escape while focus is in the dock', async () => {
    const user = userEvent.setup()
    agents.openAsks.mockResolvedValue({ data: [commandAsk] })
    await mountView()
    expect(screen.getByRole('group', { name: 'Run tests' }).matches(':focus')).toBe(true)
    await user.keyboard('{Escape}')
    expect(agents.answer).toHaveBeenCalledWith(answered('reject'))
  })

  it('answers with the option whose number is pressed while focus is in the dock', async () => {
    const user = userEvent.setup()
    agents.openAsks.mockResolvedValue({ data: [commandAsk] })
    await mountView()
    expect(screen.getByRole('group', { name: 'Run tests' }).matches(':focus')).toBe(true)
    await user.keyboard('2')
    expect(agents.answer).toHaveBeenCalledWith(answered('allow-with-updates'))
  })
})

describe('AgentView ask dock and the box', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  it('answers nothing on Enter in the box', async () => {
    const user = userEvent.setup()
    agents.openAsks.mockResolvedValue({ data: [commandAsk] })
    await mountView()
    await user.click(box())
    await user.keyboard('Use pnpm{Enter}')
    expect(agents.answer).not.toHaveBeenCalled()
  })

  it('leaves focus in another pane when an ask arrives', async () => {
    render(<input aria-label="Shell pane" />)
    await mountView()
    screen.getByLabelText('Shell pane').focus()
    act(() => permissions.deliver({ sessionId: 'agent-1', ask: commandAsk }))
    expect(screen.getByLabelText('Shell pane').matches(':focus')).toBe(true)
  })

  it('leaves focus in a box that holds text when an ask arrives', async () => {
    const user = userEvent.setup()
    await mountView()
    await user.type(box(), 'Half a thought')
    act(() => permissions.deliver({ sessionId: 'agent-1', ask: commandAsk }))
    expect(box().matches(':focus')).toBe(true)
  })
})

describe('AgentView ask dock buttons', () => {
  it('makes Allow the one primary button and the reject option quiet', async () => {
    agents.openAsks.mockResolvedValue({ data: [commandAsk] })
    await mountView()
    const primary = screen
      .getAllByRole('button')
      .filter((button) => button.className.includes('tmui-button--primary'))
    expect(primary.map((button) => button.textContent)).toEqual(['1Yes'])
    expect(screen.getByRole('button', { name: 'No' }).className).toContain('tmui-button--ghost')
  })
})

describe('AgentView Needs you line', () => {
  beforeEach(runningTurnAt4s)
  afterEach(() => vi.useRealTimers())

  it('says how long the ask has waited on its step', async () => {
    agents.openAsks.mockResolvedValue({ data: [commandAsk] })
    agents.history.mockResolvedValue(runningTurn())
    await mountView()
    await act(async () => vi.advanceTimersByTime(180_000))
    expect(screen.getByText('waiting 3m 0s')).toBeTruthy()
  })
})

const envResult = (body: object) => ({
  type: 'content',
  content: { type: 'text', text: JSON.stringify(body) },
})

const envCall = (name: string, extra: Partial<Extract<AgentUpdate, object>> = {}): AgentUpdate =>
  ({
    sessionUpdate: 'tool_call',
    toolCallId: `call-${name}`,
    title: `mcp__terminator__${name}`,
    status: 'completed',
    ...extra,
  }) as AgentUpdate

/** The adapter's options for a Terminator tool that always asks. */
const yesNo = [
  { optionId: 'allow-once', name: 'Yes', kind: 'allow_once' },
  { optionId: 'reject', name: 'No', kind: 'reject_once' },
] as const

const allowHostAsk: AgentPermissionAsk = {
  ...ask,
  toolCallId: 'call-env_allow_host',
  title: 'mcp__terminator__env_allow_host',
  kind: 'other',
  rawInput: { host: 'cdn.playwright.dev' },
  options: [...yesNo],
}

describe('AgentView environment allow-host ask', () => {
  beforeEach(() => useSessionStore.getState().setAgentTurn('agent-1', true))

  it('asks to let the environments reach a host, named on its Allow button', async () => {
    const user = userEvent.setup()
    agents.openAsks.mockResolvedValue({ data: [allowHostAsk] })
    agents.history.mockResolvedValue(
      replyOf([
        text('user_message_chunk', 'Run the e2e suite'),
        envCall('env_allow_host', { status: 'pending', rawInput: { host: 'cdn.playwright.dev' } }),
      ])
    )
    await mountView()
    const dock = within(
      screen.getByRole('group', { name: "Let this workspace's environments reach a new host?" })
    )
    expect(dock.getByText('cdn.playwright.dev')).toBeTruthy()
    expect(screen.getByText('to let the environment reach a host')).toBeTruthy()
    await user.click(dock.getByRole('button', { name: 'Allow cdn.playwright.dev' }))
    expect(agents.answer).toHaveBeenCalledWith(answered('allow-once'))
  })
})

describe('AgentView environment allow-host ask in a workspace', () => {
  beforeEach(() =>
    resetStore(useWorkspaceStore, {
      workspaces: [workspaceFixture({ id: 'ws-1', name: 'api-gateway' })],
      projectsByWorkspaceId: new Map([
        ['ws-1', [projectFixture({ id: 'p1', workspaceId: 'ws-1' })]],
      ]),
    })
  )
  afterEach(() => resetStore(useWorkspaceStore))

  it('names the workspace whose environments may reach the host', async () => {
    agents.openAsks.mockResolvedValue({ data: [allowHostAsk] })
    await mountView()
    expect(
      screen.getByText(/^Every environment of api-gateway can send requests there/)
    ).toBeTruthy()
  })

  it('says "this workspace" for a tab whose project is in no workspace', async () => {
    resetStore(useWorkspaceStore)
    agents.openAsks.mockResolvedValue({ data: [allowHostAsk] })
    await mountView()
    expect(screen.getByText(/^Every environment of this workspace can send/)).toBeTruthy()
  })
})

describe('AgentView environment reset ask', () => {
  it('asks to reset the environment, saying what survives', async () => {
    const user = userEvent.setup()
    agents.openAsks.mockResolvedValue({
      data: [{ ...ask, title: 'mcp__terminator__env_reset', rawInput: {}, options: [...yesNo] }],
    })
    await mountView()
    const dock = within(screen.getByRole('group', { name: 'Reset the environment?' }))
    expect(dock.getByText(/Files in the worktree and in volumes stay/)).toBeTruthy()
    await user.click(dock.getByRole('button', { name: 'No' }))
    expect(agents.answer).toHaveBeenCalledWith(answered('reject'))
  })
})

const failedRun = envCall('env_run', {
  rawInput: { command: 'npm run test:e2e' },
  content: [
    envResult({
      exitCode: 1,
      timedOut: false,
      output: '1 failed\nError: connect ECONNREFUSED cdn.playwright.dev:443',
      blocked: ['cdn.playwright.dev'],
    }),
  ],
})

/** The tab's project p1 works in the worktree /wt/limits. */
const seedWorktree = (): void =>
  resetStore(useWorkspaceStore, {
    workspaces: [workspaceFixture({ id: 'ws-1' })],
    projectsByWorkspaceId: new Map([
      ['ws-1', [projectFixture({ id: 'p1', workspaceId: 'ws-1', worktreePath: '/wt/limits' })]],
    ]),
  })

describe('AgentView environment steps on the fold line', () => {
  it('counts the steps that ran in the environment', async () => {
    agents.history.mockResolvedValue(
      replyOf([text('user_message_chunk', 'Run the e2e suite'), readCall('a'), failedRun])
    )
    await mountView()
    expect(workRow('2 steps · 1 in the environment · 0s')).toBeTruthy()
  })
})

describe('AgentView environment steps', () => {
  beforeEach(seedWorktree)
  afterEach(() => {
    resetStore(useEnvironmentsStore)
    resetStore(useWorkspaceStore)
  })

  it('shows a failed run as a VM step with its output and the host the gateway blocked', async () => {
    agents.history.mockResolvedValue(
      replyOf([text('user_message_chunk', 'Run the e2e suite'), failedRun])
    )
    await mountView()
    const step = within(screen.getByRole('group', { name: 'Ran in environment npm run test:e2e' }))
    expect(step.getByText('VM')).toBeTruthy()
    expect(step.getByText('exit 1')).toBeTruthy()
    expect(screen.getByText(/ECONNREFUSED cdn\.playwright\.dev:443/)).toBeTruthy()
    expect(screen.getByText(/The gateway blocked/).textContent).toContain('cdn.playwright.dev')
  })

  it('opens the environments panel for the tab’s folder from Show in panel', async () => {
    agents.history.mockResolvedValue(
      replyOf([text('user_message_chunk', 'Run the e2e suite'), failedRun])
    )
    await mountView()
    await userEvent.click(screen.getByRole('button', { name: 'Show in panel' }))
    expect(useEnvironmentsStore.getState().panelWorktree).toBe('/wt/limits')
  })
})

const runStep = (): HTMLDetailsElement =>
  screen.getByRole('group', { name: 'Ran in environment npm test' })

const passedRun = envResult({
  exitCode: 0,
  timedOut: false,
  output: 'Tests  2 passed (2)',
  blocked: [],
})

describe('AgentView environment step states', () => {
  it('marks a run that is still going as running, not done', async () => {
    useSessionStore.getState().setAgentTurn('agent-1', true)
    agents.history.mockResolvedValue(
      replyOf([
        text('user_message_chunk', 'Test it'),
        envCall('env_run', { status: 'in_progress', rawInput: { command: 'npm test' } }),
      ])
    )
    await mountView()
    expect(within(runStep()).getByText('now')).toBeTruthy()
    expect(within(runStep()).queryByRole('img', { name: 'Done' })).toBeNull()
  })

  it("keeps a passing run's output folded, and says its result", async () => {
    agents.history.mockResolvedValue(
      replyOf([
        text('user_message_chunk', 'Test it'),
        envCall('env_run', { rawInput: { command: 'npm test' }, content: [passedRun] }),
      ])
    )
    await mountView()
    expect(runStep().open).toBe(false)
    expect(within(runStep()).getByText('2 passed')).toBeTruthy()
  })
})

describe('AgentView environment step that failed', () => {
  it('opens the turn row and the step when the run exited non-zero', async () => {
    agents.history.mockResolvedValue(
      replyOf([text('user_message_chunk', 'Run the e2e suite'), failedRun])
    )
    await mountView()
    expect(workRow('1 step · 1 in the environment · 0s').open).toBe(true)
    expect(
      screen.getByRole<HTMLDetailsElement>('group', { name: 'Ran in environment npm run test:e2e' })
        .open
    ).toBe(true)
  })
})

const noSpecStart = envCall('env_up', {
  status: 'failed',
  content: [
    {
      type: 'content',
      content: { type: 'text', text: 'No .devcontainer/devcontainer.json in this worktree' },
    },
  ],
})

describe('AgentView environment setup offer', () => {
  it('offers to set up an environment after a start that found no spec, filling the box', async () => {
    agents.history.mockResolvedValue(
      replyOf([text('user_message_chunk', 'Start the environment'), noSpecStart])
    )
    await mountView()
    const offer = within(
      screen.getByRole('group', { name: 'This worktree has no environment yet' })
    )
    await userEvent.click(offer.getByRole('button', { name: 'Set up an environment' }))
    expect(box().value).toBe(environmentSetupPrompt())
    expect(agents.prompt).not.toHaveBeenCalled()
  })
})

describe('AgentView environment setup offer and failed start', () => {
  it('opens the setup guide in the browser from Read the setup guide', async () => {
    agents.history.mockResolvedValue(
      replyOf([text('user_message_chunk', 'Start the environment'), noSpecStart])
    )
    await mountView()
    await userEvent.click(screen.getByRole('button', { name: 'Read the setup guide' }))
    expect(shell.openExternal).toHaveBeenCalledWith(
      'https://github.com/andytavares/terminator/blob/main/docs/user-guide/USER-GUIDE.md#environments'
    )
  })

  it('marks the failed start "no spec"', async () => {
    agents.history.mockResolvedValue(
      replyOf([text('user_message_chunk', 'Start the environment'), noSpecStart])
    )
    await mountView()
    const step = within(screen.getByRole('group', { name: 'Start environment' }))
    expect(step.getByText('no spec')).toBeTruthy()
  })
})

describe('AgentView environment line', () => {
  beforeEach(seedWorktree)
  afterEach(() => resetStore(useWorkspaceStore))

  it('sits in the composer for the worktree of the tab’s project', async () => {
    await mountView()
    const composer = within(screen.getByRole('group', { name: 'Message composer' }))
    expect(await composer.findByText('No environment for this worktree')).toBeTruthy()
    expect(readiness).toHaveBeenCalledWith({ worktree: '/wt/limits' })
  })

  it('fills the box with the setup prompt from Set up an environment', async () => {
    await mountView()
    const composer = within(screen.getByRole('group', { name: 'Message composer' }))
    await userEvent.click(await composer.findByRole('button', { name: 'Set up an environment' }))
    expect(box().value).toBe(environmentSetupPrompt())
  })
})

describe('AgentView new chat skills', () => {
  afterEach(() => resetStore(useChatContextStore))

  it('lists the skills the agent offers and fills the box with the one clicked', async () => {
    useChatContextStore.setState({ chats: new Map([['agent-1', { roots: [], mode: 'worktree' }]]) })
    agents.history.mockResolvedValue(
      replyOf([
        {
          sessionUpdate: 'available_commands_update',
          availableCommands: [
            { name: 'at:research', description: 'Turn a brief into a design document' },
            { name: 'review', description: 'Review the current diff for bugs' },
          ],
        },
      ])
    )
    await mountView()
    const skills = within(screen.getByRole('list', { name: 'Start from a skill' }))
    await userEvent.click(skills.getByRole('button', { name: /^\/review/ }))
    expect(box().value).toBe('/review ')
  })
})

describe('AgentView environment line in a new chat', () => {
  afterEach(() => resetStore(useChatContextStore))
  const chatIn = (mode: 'worktree' | 'checkout') =>
    useChatContextStore.setState({
      chats: new Map([['agent-1', { roots: [{ kind: 'folder', path: '/repos/api' }], mode }]]),
    })

  it('offers the environment of the folder a chat runs in, before its first message', async () => {
    chatIn('checkout')
    await mountView()
    const composer = within(screen.getByRole('group', { name: 'Message composer' }))
    expect(await composer.findByText('No environment for this worktree')).toBeTruthy()
    expect(readiness).toHaveBeenCalledWith({ worktree: '/repos/api' })
  })

  it('offers none while the chat will cut a worktree it has not made yet', async () => {
    useChatContextStore.setState({
      chats: new Map([
        ['agent-1', { roots: [{ kind: 'workspace', workspaceId: 'ws-1' }], mode: 'worktree' }],
      ]),
    })
    await mountView()
    expect(readiness).not.toHaveBeenCalled()
  })
})
