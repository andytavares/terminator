import { describe, it, expect } from 'vitest'
import { coreAsksFrom, finishedFacts } from '../../../../src/home/core-asks'
import { fact } from '../sidebar/fixtures/facts'

const titles = new Map([['linear:TAV-31', 'Rate limit']])
const agent = {
  agentId: 'claude',
  transport: 'tui',
  sessionId: 'c1',
  transcriptPath: '/t',
  cwd: '/r',
  capturedAt: 'x',
} as never

const numberedPrompt = {
  question: 'Overwrite?',
  options: [
    { number: 1, label: 'Yes' },
    { number: 2, label: 'No' },
  ],
}

describe('coreAsksFrom: awaiting input', () => {
  it('turns a numbered prompt into answer actions 1..n plus reply', () => {
    const [ask] = coreAsksFrom(
      [
        fact({
          sessionId: 's9',
          workspaceName: 'terminator',
          projectName: 'main',
          state: 'awaiting-input',
          lastActivityAt: 1000,
          choicePrompt: numberedPrompt,
          workItem: { source: 'project', ref: { tracker: 'linear', key: 'TAV-31' } },
        }),
      ],
      titles
    )
    expect(ask.id).toBe('core:answer:s9:1000')
    expect(ask.detail).toBe('Overwrite?')
    expect(ask.choices).toEqual(numberedPrompt.options)
    expect(ask.actions.map((a) => a.id)).toEqual(['choice-1', 'choice-2', 'reply'])
    expect(ask.where).toBe('terminator · TAV-31 Rate limit')
    expect(ask.open.args).toEqual({ sessionId: 's9' })
  })
})

describe('coreAsksFrom: where the work is', () => {
  const where = (patch: Parameters<typeof fact>[0]) => coreAsksFrom([fact(patch)], titles)[0]

  it('names the tab when the workspace has no ticket and no branch', () => {
    const ask = where({ state: 'awaiting-input', branch: null, name: 'terminal 3' })
    expect(ask.where).toBe('Personal · terminal 3')
  })

  it('names its work even for a scratch terminal with nothing to show', () => {
    const ask = where({
      state: 'idle',
      agent,
      lastActivityAt: 500,
      turnEndedAt: 500,
      workspaceName: null,
      branch: null,
      name: 'terminal 3',
      latestLine: 'Done',
    })
    expect(ask.where).toBe('Scratch terminal · tab “terminal 3”')
    expect(ask.detail).toBe('Last output: Done')
  })
})

describe('coreAsksFrom: since follows the start of the ask, not the output', () => {
  const asking = { state: 'awaiting-input', lastActivityAt: 9000 } as const

  it('keeps since at when the session started asking, while output moves lastActivityAt', () => {
    const [ask] = coreAsksFrom([fact({ ...asking, askedAt: 4000 })], titles)
    expect(ask.since).toBe(new Date(4000).toISOString())
  })

  it('keeps the ask id when output moves lastActivityAt, so the card does not remount', () => {
    const idAt = (lastActivityAt: number) =>
      coreAsksFrom([fact({ ...asking, sessionId: 's9', askedAt: 4000, lastActivityAt })], titles)[0]
        .id
    expect(idAt(9000)).toBe(idAt(10000))
  })

  it('gives a new ask after an answer a new id, because askedAt starts again', () => {
    const idAsked = (askedAt: number) =>
      coreAsksFrom([fact({ ...asking, sessionId: 's9', askedAt })], titles)[0].id
    expect(idAsked(4000)).not.toBe(idAsked(8000))
  })

  it('keys the id on lastActivityAt when no start is known', () => {
    const [ask] = coreAsksFrom([fact({ ...asking, sessionId: 's9', askedAt: null })], titles)
    expect(ask.id).toBe('core:answer:s9:9000')
  })

  it('falls back to lastActivityAt when no start is known', () => {
    const [ask] = coreAsksFrom([fact({ ...asking, askedAt: null })], titles)
    expect(ask.since).toBe(new Date(9000).toISOString())
  })
})

describe('coreAsksFrom: awaiting input without a prompt', () => {
  it('uses the free-text ask message, then the latest line, when there is no prompt', () => {
    const base = { state: 'awaiting-input' as const, latestLine: 'last line' }
    expect(coreAsksFrom([fact({ ...base, askMessage: 'Allow Bash?' })], titles)[0].detail).toBe(
      'Allow Bash?'
    )
    expect(coreAsksFrom([fact(base)], titles)[0].detail).toBe('last line')
    expect(coreAsksFrom([fact(base)], titles)[0].actions).toEqual([
      { id: 'reply', label: 'Reply', primary: true },
    ])
  })

  it('gives a new wait a new id', () => {
    const wait = (at: number) =>
      coreAsksFrom([fact({ state: 'awaiting-input', lastActivityAt: at })], titles)[0].id
    expect(wait(1)).not.toBe(wait(2))
  })
})

const finished = {
  state: 'idle' as const,
  agent,
  lastActivityAt: 500,
  turnEndedAt: 500,
  branch: 'tav-31',
}

describe('coreAsksFrom: finished while away', () => {
  it('raises a finished ask for an agent that went idle after you last looked', () => {
    const [ask] = coreAsksFrom(
      [fact({ ...finished, lastAttendedAt: 100, description: 'Add limits' })],
      titles
    )
    expect(ask).toMatchObject({ kind: 'finished', title: 'Agent finished', detail: 'Add limits' })
    expect(ask.actions.map((a) => a.id)).toEqual(['review-changes'])
  })

  it('falls back to the last output, then the branch, when there is no description', () => {
    expect(
      coreAsksFrom([fact({ ...finished, latestLine: 'All tests pass' })], titles)[0].detail
    ).toBe('Last output: All tests pass')
    expect(coreAsksFrom([fact(finished)], titles)[0].detail).toBe('tav-31')
  })

  it('raises nothing when the session was attended after it finished', () => {
    expect(coreAsksFrom([fact({ ...finished, lastAttendedAt: 600 })], titles)).toEqual([])
  })

  it('raises nothing for a plain shell, a closed session or a working agent', () => {
    expect(coreAsksFrom([fact({ ...finished, agent: null })], titles)).toEqual([])
    expect(coreAsksFrom([fact({ ...finished, isClosed: true })], titles)).toEqual([])
    expect(coreAsksFrom([fact({ ...finished, state: 'working' })], titles)).toEqual([])
  })
})

describe('coreAsksFrom: finished follows the turn end, not the screen', () => {
  it('raises nothing when only the screen repainted after you looked, such as a status line redraw', () => {
    const redrawn = fact({ ...finished, lastAttendedAt: 600, lastActivityAt: 9000 })
    expect(coreAsksFrom([redrawn], titles)).toEqual([])
  })

  it('keeps the same id across screen repaints of one finished turn', () => {
    const idAt = (lastActivityAt: number) =>
      coreAsksFrom([fact({ ...finished, lastActivityAt })], titles)[0].id
    expect(idAt(9000)).toBe(idAt(500))
  })

  it('raises a new ask with a new id when a later turn ends after you looked', () => {
    const [ask] = coreAsksFrom(
      [fact({ ...finished, lastAttendedAt: 600, turnEndedAt: 700 })],
      titles
    )
    expect(ask.kind).toBe('finished')
    expect(ask.id).not.toBe(coreAsksFrom([fact(finished)], titles)[0].id)
  })

  it('raises nothing for an agent whose turn end was never reported', () => {
    expect(coreAsksFrom([fact({ ...finished, turnEndedAt: null })], titles)).toEqual([])
  })
})

describe('finishedFacts', () => {
  it('counts files and lines', () => {
    expect(finishedFacts({ files: 4, added: 210, removed: 8 })).toEqual(['4 files', '+210 −8'])
    expect(finishedFacts({ files: 1, added: 1, removed: 0 })[0]).toBe('1 file')
  })
  it('says nothing for no changes', () => {
    expect(finishedFacts(null)).toEqual([])
    expect(finishedFacts({ files: 0, added: 0, removed: 0 })).toEqual([])
  })
})

describe('coreAsksFrom: told or guessed', () => {
  it('marks an answer inferred when a bell or a screen choice raised it, not when the agent did', () => {
    const [guessed] = coreAsksFrom(
      [fact({ state: 'awaiting-input', askInferred: true, askSignal: 'bell' })],
      titles
    )
    const [told] = coreAsksFrom([fact({ state: 'awaiting-input', askMessage: 'Allow?' })], titles)
    expect(guessed.inferred).toBe(true)
    expect(told.inferred).toBeUndefined()
  })
})

const tea = [
  { label: 'Yes', description: 'You like tea.' },
  { label: 'No', description: "You don't like tea." },
]
const asked = (patch: Partial<Parameters<typeof fact>[0]>) =>
  coreAsksFrom(
    [fact({ state: 'awaiting-input', askMessage: 'Do you like tea?', askOptions: tea, ...patch })],
    titles
  )[0]

describe('coreAsksFrom: the question hook names the answers', () => {
  it('shows the label alone where the screen joined its description onto it', () => {
    const ask = asked({
      choicePrompt: {
        question: 'Do you like tea?',
        options: [
          { number: 1, label: 'Yes You like tea.' },
          { number: 2, label: "No You don't like tea." },
          { number: 3, label: 'Type something else.' },
        ],
      },
    })
    expect(ask.choices).toEqual([
      { number: 1, label: 'Yes', description: 'You like tea.' },
      { number: 2, label: 'No', description: "You don't like tea." },
      { number: 3, label: 'Type something else.' },
    ])
    expect(ask.actions.map((a) => a.label)).toEqual(['Yes', 'No', 'Type something else.', 'Reply'])
  })
})

describe('coreAsksFrom: the hook names only what it asked', () => {
  it("keeps the screen's own label when it is not the hook's option, as on a later tab", () => {
    const ask = asked({
      choicePrompt: { question: 'Milk?', options: [{ number: 1, label: 'Oat' }] },
    })
    expect(ask.choices).toEqual([{ number: 1, label: 'Oat' }])
  })

  it("keeps a later tab's labels when one starts like the first question's option", () => {
    const ask = asked({
      choicePrompt: { question: 'Keep the cup?', options: [{ number: 1, label: 'Yes, keep it' }] },
    })
    expect(ask.choices).toEqual([{ number: 1, label: 'Yes, keep it' }])
  })
})

describe('coreAsksFrom: the screen decides which answer keys there are', () => {
  it('offers no answer keys until the screen shows the picker, since a key types into it', () => {
    const ask = asked({ choicePrompt: null })
    expect(ask.choices).toBeUndefined()
  })

  it('leaves a choice whose hook option has no label as the screen shows it', () => {
    const ask = asked({
      askOptions: [{ label: '', description: '' }, tea[1]],
      choicePrompt: {
        question: 'Do you like tea?',
        options: [
          { number: 1, label: 'Maybe' },
          { number: 2, label: "No You don't like tea." },
        ],
      },
    })
    expect(ask.choices).toEqual([
      { number: 1, label: 'Maybe' },
      { number: 2, label: 'No', description: "You don't like tea." },
    ])
  })
})
