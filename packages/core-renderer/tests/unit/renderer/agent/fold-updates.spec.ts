import { describe, it, expect } from 'vitest'
import {
  testResultOf,
  emptyTranscript,
  environmentStep,
  foldUpdates,
  inputSummary,
  relativeTo,
  splitTurns,
  toolLabel,
  toolStatus,
  turnState,
  type ToolEntry,
  type TranscriptEntry,
} from '../../../../src/components/agent/fold-updates'
import type { AgentUpdate } from '@terminator/extension-sdk'

const chunk = (sessionUpdate: string, text: string): AgentUpdate => ({
  sessionUpdate,
  content: { type: 'text', text },
})

/** Folds the updates one second apart, starting at 0. */
const foldAll = (updates: AgentUpdate[]) =>
  updates.reduce(
    (transcript, update, i) => foldUpdates(transcript, update, i * 1000),
    emptyTranscript
  )

describe('foldUpdates', () => {
  it('joins consecutive chunks of one kind into one message', () => {
    const { entries } = foldAll([
      chunk('agent_message_chunk', 'Hel'),
      chunk('agent_message_chunk', 'lo'),
    ])
    expect(entries).toEqual([{ kind: 'message', role: 'agent', text: 'Hello', at: 1000 }])
  })

  it('keeps each sent message apart, since main publishes one chunk per message', () => {
    const { entries } = foldAll([
      chunk('user_message_chunk', 'first'),
      chunk('user_message_chunk', 'actually, this'),
    ])
    expect(entries).toEqual([
      { kind: 'message', role: 'user', text: 'first', at: 0 },
      { kind: 'message', role: 'user', text: 'actually, this', at: 1000 },
    ])
  })

  it('starts a new message when the kind changes', () => {
    const { entries } = foldAll([
      chunk('user_message_chunk', 'hi'),
      chunk('agent_thought_chunk', 'hmm'),
      chunk('agent_message_chunk', 'yes'),
    ])
    expect(entries.map((e) => e.kind === 'message' && e.role)).toEqual(['user', 'thought', 'agent'])
  })
})

describe('foldUpdates — sent images', () => {
  it('keeps the images sent with a message on that message, in order', () => {
    const image = (data: string): AgentUpdate => ({
      sessionUpdate: 'user_message_chunk',
      content: { type: 'image', mimeType: 'image/png', data },
    })
    const { entries } = foldAll([
      chunk('user_message_chunk', 'what is wrong here?'),
      image('aW1nMQ=='),
      image('aW1nMg=='),
    ])
    expect(entries).toEqual([
      {
        kind: 'message',
        role: 'user',
        text: 'what is wrong here?',
        at: 0,
        images: [
          { mimeType: 'image/png', data: 'aW1nMQ==' },
          { mimeType: 'image/png', data: 'aW1nMg==' },
        ],
      },
    ])
  })
})

describe('foldUpdates — tool calls', () => {
  it('creates a tool call and updates it in place by toolCallId', () => {
    const { entries } = foldAll([
      {
        sessionUpdate: 'tool_call',
        toolCallId: 't1',
        title: 'Run tests',
        kind: 'execute',
        status: 'pending',
        rawInput: { command: 'npm test' },
      },
      chunk('agent_message_chunk', 'running'),
      { sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed' },
    ])
    expect(entries).toHaveLength(2)
    expect(entries[0]).toMatchObject({
      kind: 'tool',
      toolCallId: 't1',
      title: 'Run tests',
      toolKind: 'execute',
      status: 'completed',
      detail: 'npm test',
    })
  })
})

describe('foldUpdates — tool output', () => {
  it('keeps a diff and text output from a tool call update', () => {
    const { entries } = foldAll([
      {
        sessionUpdate: 'tool_call',
        toolCallId: 't1',
        title: 'Edit',
        locations: [{ path: '/a.ts' }],
      },
      {
        sessionUpdate: 'tool_call_update',
        toolCallId: 't1',
        content: [
          { type: 'diff', path: '/a.ts', oldText: 'a', newText: 'b' },
          { type: 'content', content: { type: 'text', text: 'done' } },
        ],
      },
    ])
    expect(entries[0]).toMatchObject({
      detail: '/a.ts',
      output: [
        { kind: 'diff', path: '/a.ts', oldText: 'a', newText: 'b' },
        { kind: 'text', text: 'done' },
      ],
    })
  })

  it('ignores an update for a tool call it never saw', () => {
    expect(foldAll([{ sessionUpdate: 'tool_call_update', toolCallId: 'x' }]).entries).toEqual([])
  })
})

describe('foldUpdates — plan and usage', () => {
  it('replaces the plan on each plan update', () => {
    const plan = (content: string): AgentUpdate => ({
      sessionUpdate: 'plan',
      entries: [{ content, status: 'pending', priority: 'high' }],
    })
    expect(foldAll([plan('one'), plan('two')]).plan).toEqual([
      { content: 'two', status: 'pending', priority: 'high' },
    ])
  })

  it('keeps the latest usage while later entries arrive', () => {
    const state = foldAll([
      {
        sessionUpdate: 'usage_update',
        used: 50,
        size: 200,
        cost: { amount: 0.5, currency: 'USD' },
      },
      chunk('agent_message_chunk', 'x'),
    ])
    expect(state.usage).toEqual({ used: 50, size: 200, cost: { amount: 0.5, currency: 'USD' } })
  })

  it('draws nothing for an update it does not know, but notes when it came', () => {
    const updates: AgentUpdate[] = [
      chunk('agent_message_chunk', 'Hi'),
      { sessionUpdate: 'current_mode_update' },
    ]
    expect(foldAll(updates)).toEqual({ ...foldAll(updates.slice(0, 1)), updatedAt: 1000 })
  })
})

const commandsUpdate = (availableCommands: unknown[]): AgentUpdate => ({
  sessionUpdate: 'available_commands_update',
  availableCommands,
})

describe('foldUpdates — skills and commands', () => {
  it('keeps each command with its description and input hint, as the Claude adapter sends them', () => {
    const { commands } = foldAll([
      commandsUpdate([
        { name: 'at:research', description: 'Write a design document', input: { hint: 'brief' } },
        { name: 'compact', description: 'Clear history', input: null },
      ]),
    ])
    expect(commands).toEqual([
      { name: 'at:research', description: 'Write a design document', hint: 'brief' },
      { name: 'compact', description: 'Clear history', hint: null },
    ])
  })

  it('replaces the whole list with each update, so a removed skill goes away', () => {
    const { commands } = foldAll([
      commandsUpdate([{ name: 'old', description: '' }]),
      commandsUpdate([{ type: 'command', name: 'new', description: '' }]),
    ])
    expect(commands.map((command) => command.name)).toEqual(['new'])
  })

  it('leaves out an entry of another type, which is not a slash command', () => {
    const { commands } = foldAll([
      commandsUpdate([
        { type: '_menu', name: 'settings', description: '' },
        { type: 'command', name: 'review', description: '' },
      ]),
    ])
    expect(commands.map((command) => command.name)).toEqual(['review'])
  })
})

describe('foldUpdates — times', () => {
  it('stamps a tool call with the time of its last update', () => {
    const { entries } = foldAll([
      { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Read', status: 'pending' },
      { sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed' },
    ])
    expect(entries[0].at).toBe(1000)
  })
})

describe('splitTurns — time worked', () => {
  it('measures a turn from the sent message to the last update after it', () => {
    const transcript = foldAll([
      chunk('user_message_chunk', 'fix it'),
      { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Read', status: 'pending' },
      chunk('agent_message_chunk', 'Done'),
      { sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed' },
    ])
    expect(splitTurns(transcript.entries)[0].workedMs).toBe(3000)
  })

  it('has no time for entries before the first prompt, or a prompt with no answer yet', () => {
    const transcript = foldAll([
      chunk('agent_message_chunk', 'Hello'),
      chunk('user_message_chunk', 'fix it'),
    ])
    expect(splitTurns(transcript.entries).map((turn) => turn.workedMs)).toEqual([null, null])
  })
})

describe('inputSummary', () => {
  it.each([
    [{ command: 'ls' }, 'ls'],
    [{ file_path: '/a.ts' }, '/a.ts'],
    [{ path: '/b.ts' }, '/b.ts'],
    [{ other: 1 }, null],
    ['text', null],
  ])('reads %j as %j', (input, expected) => {
    expect(inputSummary(input)).toBe(expected)
  })
})

const edit = (id: string, path: string, change: [string | null, string]): AgentUpdate => ({
  sessionUpdate: 'tool_call',
  toolCallId: id,
  title: 'Edit',
  content: [{ type: 'diff', path, oldText: change[0], newText: change[1] }],
})

describe('splitTurns', () => {
  it('counts two edits to one file as one changed file, per turn', () => {
    const { entries } = foldAll([
      chunk('user_message_chunk', 'first'),
      edit('t1', '/r/a.ts', ['one', 'two']),
      edit('t2', '/r/a.ts', ['two', 'two\nthree']),
      chunk('user_message_chunk', 'second'),
      edit('t3', '/r/b.ts', ['x', 'y']),
    ])
    const turns = splitTurns(entries)
    expect(turns).toHaveLength(2)
    expect(turns[0].changes).toEqual([{ path: '/r/a.ts', added: 2, removed: 1 }])
    expect(turns[1].changes).toEqual([{ path: '/r/b.ts', added: 1, removed: 1 }])
  })

  it('keeps a null old text as null', () => {
    const { entries } = foldAll([edit('t1', '/r/a.ts', [null, 'snippet'])])
    expect(entries[0]).toMatchObject({ output: [{ kind: 'diff', oldText: null }] })
  })

  it('has no changes for a text-only turn', () => {
    expect(splitTurns(foldAll([chunk('agent_message_chunk', 'hi')]).entries)[0].changes).toEqual([])
  })
})

describe('relativeTo — a symlinked folder', () => {
  it('matches a path the agent reports through /private, as macOS resolves /var and /tmp', () => {
    expect(relativeTo('/var/folders/x/repo', '/private/var/folders/x/repo/src/a.ts')).toBe(
      'src/a.ts'
    )
  })
})

describe('relativeTo', () => {
  it('strips the session directory and leaves other paths alone', () => {
    expect(relativeTo('/r', '/r/src/a.ts')).toBe('src/a.ts')
    expect(relativeTo('/r', '/rx/a.ts')).toBe('/rx/a.ts')
    expect(relativeTo('', '/r/a.ts')).toBe('/r/a.ts')
  })
})

const tool = (fields: Partial<ToolEntry>): ToolEntry => ({
  kind: 'tool',
  toolCallId: 't1',
  title: '',
  toolKind: null,
  status: null,
  detail: null,
  output: [],
  at: 0,
  ...fields,
})

describe('toolLabel', () => {
  it('names a command the agent sent as its title "Ran", with the command once', () => {
    const ran = tool({ toolKind: 'execute', title: 'npm test', detail: 'npm test' })
    expect(toolLabel(ran, '/r')).toEqual({ title: 'Ran', detail: 'npm test' })
  })

  it('keeps the title of a read and shows its path relative to the session folder', () => {
    const read = tool({ toolKind: 'read', title: 'Read', detail: '/r/src/a.ts' })
    expect(toolLabel(read, '/r')).toEqual({ title: 'Read', detail: 'src/a.ts' })
  })

  it('shows no detail when the tool names no command or path', () => {
    const search = tool({ toolKind: 'search', title: 'Find tools' })
    expect(toolLabel(search, '/r')).toEqual({ title: 'Find tools', detail: null })
  })

  it('drops a path the Claude adapter already put in the title, as "Read src/a.ts"', () => {
    const read = tool({ toolKind: 'read', title: 'Read src/a.ts', detail: '/r/src/a.ts' })
    expect(toolLabel(read, '/r')).toEqual({ title: 'Read src/a.ts', detail: null })
  })

  it('drops a detail that repeats the title of a tool that is not a command', () => {
    const fetch = tool({ toolKind: 'fetch', title: 'https://a.dev', detail: 'https://a.dev' })
    expect(toolLabel(fetch, '/r')).toEqual({ title: 'https://a.dev', detail: null })
  })
})

describe('toolStatus', () => {
  it.each([
    ['pending', 'pending'],
    ['in_progress', 'in_progress'],
    ['completed', 'completed'],
    ['failed', 'failed'],
    ['cancelled', 'cancelled'],
    [null, 'pending'],
    ['paused', 'pending'],
  ] as const)('reads %j as %j', (status, expected) => {
    expect(toolStatus(status)).toBe(expected)
  })
})

const prompt = (at: number): TranscriptEntry => ({ kind: 'message', role: 'user', text: 'fix', at })

/** One turn: the prompt, then each tool call as id and status. */
const turnOf = (...steps: [string, string][]) =>
  splitTurns([prompt(0), ...steps.map(([toolCallId, status]) => tool({ toolCallId, status }))])[0]

const idle = { running: false, last: true, exited: false, asks: [] }

describe('turnState — asks and a running turn', () => {
  it('reads the last turn of a running session as running', () => {
    const turn = turnOf(['t1', 'in_progress'])
    expect(turnState(turn, { ...idle, running: true })).toBe('running')
  })

  it('reads a turn whose step waits on a permission ask as needing you, even on a failed step', () => {
    const turn = turnOf(['t1', 'failed'])
    expect(turnState(turn, { ...idle, running: true, asks: [{ toolCallId: 't1' }] })).toBe(
      'needs-you'
    )
  })

  it('reads the last turn as needing you while a questions ask is open', () => {
    const turn = turnOf(['t1', 'completed'])
    expect(turnState(turn, { ...idle, running: true, asks: [{}] })).toBe('needs-you')
  })

  it('reads an earlier turn as done while the session runs', () => {
    const turn = turnOf(['t1', 'completed'])
    expect(turnState(turn, { ...idle, running: true, last: false })).toBe('done')
  })
})

describe('turnState — a finished turn', () => {
  it('reads a finished turn whose last step failed as failed', () => {
    expect(turnState(turnOf(['t1', 'completed'], ['t2', 'failed']), idle)).toBe('failed')
  })

  it('reads a finished turn whose environment run exited 1 as failed', () => {
    const run = tool({
      title: 'mcp__terminator__env_run',
      status: 'completed',
      output: [{ kind: 'text', text: runResult({ exitCode: 1 }) }],
    })
    expect(turnState(splitTurns([prompt(0), run])[0], idle)).toBe('failed')
  })

  it('reads the last turn as failed when the agent exited during a step', () => {
    expect(turnState(turnOf(['t1', 'in_progress']), { ...idle, exited: true })).toBe('failed')
  })

  it('reads a finished turn whose steps all completed as done', () => {
    expect(turnState(turnOf(['t1', 'failed'], ['t2', 'completed']), idle)).toBe('done')
  })
})

function runResult(fields: Partial<{ exitCode: number; timedOut: boolean; blocked: string[] }>) {
  return JSON.stringify({ exitCode: 0, timedOut: false, output: 'ok', blocked: [], ...fields })
}

const envTool = (name: string, text: string, fields: Partial<ToolEntry> = {}) =>
  tool({
    title: `mcp__terminator__${name}`,
    status: 'completed',
    output: [{ kind: 'text', text }],
    ...fields,
  })

describe('environmentStep — env_run exit', () => {
  it('reads a run that exits 0 as a step that did not fail, with its command and output', () => {
    const run = envTool('env_run', runResult({}), { detail: 'npm test' })
    expect(environmentStep(run)).toEqual({
      verb: 'Ran in environment',
      subject: 'npm test',
      failed: false,
      exitCode: 0,
      output: 'ok',
      blocked: [],
    })
  })

  it('reads a run that exits 1 as failed with exit code 1, though the tool call completed', () => {
    const run = environmentStep(envTool('env_run', runResult({ exitCode: 1 })))
    expect(run).toMatchObject({ failed: true, exitCode: 1 })
  })

  it('reads a run that timed out as failed', () => {
    const run = envTool('env_run', runResult({ exitCode: 0, timedOut: true }))
    expect(environmentStep(run)?.failed).toBe(true)
  })

  it('lists the hosts the gateway blocked during the run', () => {
    const run = envTool('env_run', runResult({ exitCode: 1, blocked: ['cdn.playwright.dev'] }))
    expect(environmentStep(run)?.blocked).toEqual(['cdn.playwright.dev'])
  })
})

describe('environmentStep — env_run result', () => {
  it('reads the result when the text arrives fenced as json', () => {
    const run = envTool('env_run', '```json\n' + runResult({ exitCode: 2 }) + '\n```')
    expect(environmentStep(run)).toMatchObject({ failed: true, output: 'ok' })
  })

  it('matches the tool of the terminator-dev server too', () => {
    const run = envTool('env_run', runResult({}), { title: 'mcp__terminator-dev__env_run' })
    expect(environmentStep(run)?.verb).toBe('Ran in environment')
  })

  it('keeps the verb and takes the failure from the status when the result is not a run result', () => {
    const run = envTool('env_run', 'Environments are off', { status: 'failed' })
    expect(environmentStep(run)).toMatchObject({
      verb: 'Ran in environment',
      failed: true,
      exitCode: null,
      output: null,
      blocked: [],
    })
  })
})

const ENVIRONMENT_STEPS = [
  {
    name: 'env_status',
    text: JSON.stringify({ state: 'down' }),
    verb: 'Checked environment',
    subject: 'not started',
  },
  {
    name: 'env_status',
    text: JSON.stringify({ state: 'up' }),
    verb: 'Checked environment',
    subject: 'up',
  },
  {
    name: 'env_up',
    text: JSON.stringify({ state: 'up', url: 'http://localhost:8000' }),
    verb: 'Started environment',
    subject: 'http://localhost:8000',
  },
  {
    name: 'env_open',
    text: JSON.stringify({ url: 'http://localhost:8000/' }),
    verb: 'Found preview address',
    subject: 'http://localhost:8000/',
  },
  {
    name: 'env_reset',
    text: JSON.stringify({ state: 'up' }),
    verb: 'Reset environment',
    subject: null,
  },
  {
    name: 'env_logs',
    text: JSON.stringify({ text: 'npm ci' }),
    verb: 'Read environment log',
    subject: null,
  },
]

describe('environmentStep — verbs and subjects', () => {
  it.each(ENVIRONMENT_STEPS)(
    'reads $name with $text as "$verb"',
    ({ name, text, verb, subject }) => {
      expect(environmentStep(envTool(name, text))).toMatchObject({
        verb,
        subject,
        failed: false,
        exitCode: null,
      })
    }
  )
})

describe('environmentStep — hosts and errors', () => {
  it('names the host an allow-host call opens', () => {
    const allow = envTool('env_allow_host', JSON.stringify({ allowed: 'cdn.playwright.dev' }), {
      detail: 'cdn.playwright.dev',
    })
    expect(environmentStep(allow)).toMatchObject({
      verb: 'Allow host',
      subject: 'cdn.playwright.dev',
    })
  })

  it('lists the hosts of the blocked requests', () => {
    const events = [
      { host: 'cdn.playwright.dev', action: 'block' },
      { host: 'registry.npmjs.org', action: 'allow' },
      { host: 'cdn.playwright.dev', action: 'block' },
    ]
    expect(environmentStep(envTool('env_egress', JSON.stringify(events)))).toMatchObject({
      verb: 'Listed blocked requests',
      blocked: ['cdn.playwright.dev'],
    })
  })
})

describe('environmentStep — errors and other tools', () => {
  it('shows the error of an environment that failed to start', () => {
    const up = envTool('env_up', 'No .devcontainer/devcontainer.json', { status: 'failed' })
    expect(environmentStep(up)).toMatchObject({
      verb: 'Start environment',
      failed: true,
      output: 'No .devcontainer/devcontainer.json',
    })
  })

  it('is null for a tool that is not an environment tool', () => {
    expect(environmentStep(envTool('workspace_list', '[]'))).toBeNull()
  })
})

describe('testResultOf', () => {
  it.each([
    ['vitest', ' Test Files  1 passed (1)\n      Tests  12 passed (12)', '12 passed'],
    ['pytest', '===== 2 passed in 0.12s =====', '2 passed'],
    ['playwright', '  3 passed (4.1s)', '3 passed'],
  ])('reads the last pass count %s prints', (_runner, output, result) => {
    expect(testResultOf(output)).toBe(result)
  })

  it('is undefined for output with no pass count', () => {
    expect(testResultOf('Compiled in 2.1s')).toBeUndefined()
  })
})
