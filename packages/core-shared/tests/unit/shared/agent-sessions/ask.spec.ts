import { describe, it, expect } from 'vitest'
import {
  askChangeOf,
  isFocusReport,
  isNavigationKey,
  parseAskReport,
  turnChangeOf,
} from '../../../../src/agent-sessions/ask'

const report = (over: Record<string, unknown> = {}) =>
  parseAskReport({
    terminal: 't1',
    event: 'notification',
    message: 'Claude needs your permission to use Bash',
    notificationType: 'permission_prompt',
    at: '2026-10-18T10:00:00.000Z',
    ...over,
  })!

describe('parseAskReport', () => {
  it.each([[null], ['x'], [[]], [{}], [{ terminal: 't', event: 'other' }], [{ event: 'stop' }]])(
    'rejects %j',
    (value) => expect(parseAskReport(value)).toBeNull()
  )

  it('accepts a prompt, which a UserPromptSubmit hook writes', () => {
    expect(report({ event: 'prompt', notificationType: undefined }).event).toBe('prompt')
  })

  it('carries the text of a prompt, and an empty one when the hook wrote none', () => {
    expect(report({ event: 'prompt', prompt: 'fix the login test' }).prompt).toBe(
      'fix the login test'
    )
    expect(report({ event: 'prompt' }).prompt).toBe('')
  })

  it('keeps a notification without a type', () => {
    expect(report({ notificationType: undefined }).notificationType).toBeNull()
  })
})

describe('askChangeOf', () => {
  it('raises an ask for a permission prompt, with its message and time', () => {
    expect(askChangeOf(report())).toEqual({
      kind: 'set',
      ask: {
        message: 'Claude needs your permission to use Bash',
        since: '2026-10-18T10:00:00.000Z',
      },
    })
  })

  it('raises an ask for an elicitation dialog and for an unknown or missing type', () => {
    for (const notificationType of ['elicitation_dialog', 'brand_new_kind', undefined]) {
      expect(askChangeOf(report({ notificationType })).kind).toBe('set')
    }
  })

  it('ignores idle, completed and auth notifications, and asks for agent_needs_input', () => {
    expect(askChangeOf(report({ notificationType: 'agent_completed' })).kind).toBe('ignore')
    expect(askChangeOf(report({ notificationType: 'agent_needs_input' })).kind).toBe('set')
    expect(askChangeOf(report({ notificationType: 'idle_prompt' })).kind).toBe('ignore')
    expect(askChangeOf(report({ notificationType: 'auth_success' })).kind).toBe('ignore')
  })

  it('lifts the ask on stop and on an answered elicitation', () => {
    expect(askChangeOf(report({ event: 'stop', notificationType: undefined }))).toEqual({
      kind: 'clear',
    })
    expect(askChangeOf(report({ notificationType: 'elicitation_response' })).kind).toBe('clear')
  })
})

describe('a prompt', () => {
  it('lifts the ask: the operator just answered', () => {
    expect(askChangeOf(report({ event: 'prompt' }))).toEqual({ kind: 'clear' })
  })
})

describe('turnChangeOf', () => {
  it('starts a turn on a prompt, ends it on a stop, and leaves it on a notification', () => {
    expect(turnChangeOf(report({ event: 'prompt' }))).toBe(true)
    expect(turnChangeOf(report({ event: 'stop' }))).toBe(false)
    expect(turnChangeOf(report())).toBeNull()
  })
})

describe('isFocusReport', () => {
  it('is true for the terminal reporting focus in or out, false for a keystroke', () => {
    expect(isFocusReport('\x1b[I')).toBe(true)
    expect(isFocusReport('\x1b[O')).toBe(true)
    expect(isFocusReport('y')).toBe(false)
  })
})

describe('a question report, which a PreToolUse hook writes for AskUserQuestion', () => {
  const question = (over: Record<string, unknown> = {}) =>
    report({ event: 'question', notificationType: undefined, message: 'Do you like tea?', ...over })

  it('keeps every option in its place, an unlabelled one with an empty label', () => {
    const parsed = question({
      options: [
        { label: 'Yes', description: 'You like tea.' },
        { label: 'No' },
        { label: '', description: 'nameless' },
        { description: 'no label' },
        'Maybe',
        null,
      ],
    })
    expect(parsed.options).toEqual([
      { label: 'Yes', description: 'You like tea.' },
      { label: 'No', description: '' },
      { label: '', description: 'nameless' },
      { label: '', description: 'no label' },
      { label: '', description: '' },
      { label: '', description: '' },
    ])
  })

  it('has no options when the hook wrote none or wrote something else', () => {
    expect(question().options).toEqual([])
    expect(question({ options: 'Yes' }).options).toEqual([])
  })
})

describe('a question report — the ask it raises', () => {
  const question = (over: Record<string, unknown> = {}) =>
    report({ event: 'question', notificationType: undefined, message: 'Do you like tea?', ...over })

  it('raises an ask that only an answer ends, with the question, its options and the time', () => {
    const options = [{ label: 'Yes', description: 'You like tea.' }]
    expect(askChangeOf(question({ options }))).toEqual({
      kind: 'set',
      ask: {
        message: 'Do you like tea?',
        since: '2026-10-18T10:00:00.000Z',
        endsOn: 'answer',
        options,
      },
    })
  })

  it('leaves options out of the ask when there are none', () => {
    const change = askChangeOf(question())
    expect(change.kind === 'set' && 'options' in change.ask).toBe(false)
  })

  it('does not change the turn', () => {
    expect(turnChangeOf(question())).toBeNull()
  })
})

describe('an answered report, which a PostToolUse hook writes for AskUserQuestion', () => {
  const answered = report({ event: 'answered', notificationType: undefined })

  it('lifts the ask', () => {
    expect(askChangeOf(answered)).toEqual({ kind: 'clear' })
  })

  it('does not change the turn', () => {
    expect(turnChangeOf(answered)).toBeNull()
  })
})

describe('isNavigationKey', () => {
  it.each([
    ['\x1b[A'],
    ['\x1b[B'],
    ['\x1b[C'],
    ['\x1b[D'],
    ['\x1bOA'],
    ['\x1bOB'],
    ['\x1bOC'],
    ['\x1bOD'],
    ['\t'],
    ['\x1b[Z'],
  ])('is true for the arrow, Tab or Shift+Tab %j', (data) => {
    expect(isNavigationKey(data)).toBe(true)
  })

  it.each([['\x1b'], ['\r'], ['1'], ['a'], ['\x03'], ['\x1b[I']])(
    'is false for Esc, Enter, a digit, text and other input %j',
    (data) => {
      expect(isNavigationKey(data)).toBe(false)
    }
  )
})
