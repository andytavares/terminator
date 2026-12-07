import { describe, it, expect } from 'vitest'
import {
  emptyTranscript,
  foldUpdates,
  inputSummary,
  relativeTo,
  splitTurns,
  toolLabel,
  toolStatus,
  type ToolEntry,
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
