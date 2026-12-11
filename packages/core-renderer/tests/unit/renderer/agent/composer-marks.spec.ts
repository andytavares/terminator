import { describe, it, expect } from 'vitest'

import type { AgentCommand } from '../../../../src/components/agent/fold-updates'
import { composerMarks } from '../../../../src/components/agent/composer-marks'

const commands: AgentCommand[] = [
  {
    name: 'at:research',
    description: 'Turn a brief into a design document',
    hint: 'brief or path',
  },
  { name: 'compact', description: 'Clear history but keep a summary', hint: null },
]

const marksOf = (draft: string) =>
  composerMarks(draft, commands).map((segment) => [segment.kind, segment.text])

describe('composerMarks — skills', () => {
  it.each([
    ['', []],
    ['Fix the login page', [['plain', 'Fix the login page']]],
    ['/compact', [['skill', '/compact']]],
    [
      '/at:research the inbox',
      [
        ['skill', '/at:research'],
        ['plain', ' the inbox'],
      ],
    ],
    ['/unknown the inbox', [['plain', '/unknown the inbox']]],
    ['/at:researcher', [['plain', '/at:researcher']]],
    ['Run /compact later', [['plain', 'Run /compact later']]],
  ])('marks a skill only when a known one starts the draft: %j', (draft, marks) => {
    expect(marksOf(draft)).toEqual(marks)
  })
})

describe('composerMarks — inline code', () => {
  it.each([
    [
      'read `useShownInMain` first',
      [
        ['plain', 'read '],
        ['code', '`useShownInMain`'],
        ['plain', ' first'],
      ],
    ],
    ['a lone ` backtick', [['plain', 'a lone ` backtick']]],
    ['``', [['plain', '``']]],
    [
      '/compact `now`',
      [
        ['skill', '/compact'],
        ['plain', ' '],
        ['code', '`now`'],
      ],
    ],
  ])('marks inline code between two backticks on one line: %j', (draft, marks) => {
    expect(marksOf(draft)).toEqual(marks)
  })
})

describe('composerMarks — fenced code', () => {
  it.each([
    [
      'explain:\n```ts\nconst tabs = useTabs()\n```\nthanks',
      [
        ['plain', 'explain:\n'],
        ['fence', '```ts\n'],
        ['block', 'const tabs = useTabs()\n'],
        ['fence', '```\n'],
        ['plain', 'thanks'],
      ],
    ],
    [
      '```\nconst a = `b`\n```',
      [
        ['fence', '```\n'],
        ['block', 'const a = `b`\n'],
        ['fence', '```'],
      ],
    ],
  ])('marks fence lines and the code between them: %j', (draft, marks) => {
    expect(marksOf(draft)).toEqual(marks)
  })
})

it('marks to the end of the draft when a fence is still open', () => {
  expect(marksOf('```\nstill open')).toEqual([
    ['fence', '```\n'],
    ['block', 'still open'],
  ])
})
