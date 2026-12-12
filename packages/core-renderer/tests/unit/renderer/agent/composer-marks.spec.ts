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
    [
      '/compact - keep # this\n- item',
      [
        ['skill', '/compact'],
        ['plain', ' - keep # this\n'],
        ['syntax', '- '],
        ['plain', 'item'],
      ],
    ],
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

const INLINE_CASES: [string, string[][]][] = [
  [
    'make it **bold** now',
    [
      ['plain', 'make it '],
      ['syntax', '**'],
      ['strong', 'bold'],
      ['syntax', '**'],
      ['plain', ' now'],
    ],
  ],
  [
    '__bold__',
    [
      ['syntax', '__'],
      ['strong', 'bold'],
      ['syntax', '__'],
    ],
  ],
  [
    'an *aside* here',
    [
      ['plain', 'an '],
      ['syntax', '*'],
      ['emphasis', 'aside'],
      ['syntax', '*'],
      ['plain', ' here'],
    ],
  ],
  [
    '_aside_',
    [
      ['syntax', '_'],
      ['emphasis', 'aside'],
      ['syntax', '_'],
    ],
  ],
  [
    'drop ~~this~~',
    [
      ['plain', 'drop '],
      ['syntax', '~~'],
      ['strike', 'this'],
      ['syntax', '~~'],
    ],
  ],
  [
    'see [the docs](https://example.com) first',
    [
      ['plain', 'see '],
      ['syntax', '['],
      ['link', 'the docs'],
      ['syntax', '](https://example.com)'],
      ['plain', ' first'],
    ],
  ],
]

describe('composerMarks — inline Markdown', () => {
  it.each(INLINE_CASES)(
    'marks the delimiters as syntax and the text by its style: %j',
    (draft, marks) => {
      expect(marksOf(draft)).toEqual(marks)
    }
  )

  it.each([
    'rename snake_case_name to camelCase',
    '**not closed yet',
    'a lone * star',
    '2 * 3 * 4',
    'a [bracket] alone',
  ])('leaves text without a matched pair plain: %j', (draft) => {
    expect(marksOf(draft)).toEqual([['plain', draft]])
  })
})

describe('composerMarks — Markdown inside code', () => {
  it('does not mark Markdown inside inline code', () => {
    expect(marksOf('run `**args**` here')).toEqual([
      ['plain', 'run '],
      ['code', '`**args**`'],
      ['plain', ' here'],
    ])
  })

  it('does not mark Markdown inside a fence', () => {
    expect(marksOf('```\n# not a heading\n- **x**\n```')).toEqual([
      ['fence', '```\n'],
      ['block', '# not a heading\n- **x**\n'],
      ['fence', '```'],
    ])
  })
})

const LINE_CASES: [string, string[][]][] = [
  [
    '## Plan\nthen',
    [
      ['syntax', '## '],
      ['heading', 'Plan'],
      ['plain', '\nthen'],
    ],
  ],
  ['#hashtag', [['plain', '#hashtag']]],
  ['####### seven', [['plain', '####### seven']]],
  [
    '> quoted *words*',
    [
      ['syntax', '> '],
      ['quote', 'quoted '],
      ['syntax', '*'],
      ['emphasis', 'words'],
      ['syntax', '*'],
    ],
  ],
  [
    '- one\n  * two\n+ three\n12. four',
    [
      ['syntax', '- '],
      ['plain', 'one\n'],
      ['syntax', '  * '],
      ['plain', 'two\n'],
      ['syntax', '+ '],
      ['plain', 'three\n'],
      ['syntax', '12. '],
      ['plain', 'four'],
    ],
  ],
  ['a - b', [['plain', 'a - b']]],
]

describe('composerMarks — line markers', () => {
  it.each(LINE_CASES)('marks a marker only at the start of a line: %j', (draft, marks) => {
    expect(marksOf(draft)).toEqual(marks)
  })
})

it('spells the draft exactly when every kind of mark is in it', () => {
  const draft =
    '/compact # not a heading\n# Plan\n> **keep** `tabs`\n- [docs](a.md) ~~old~~ _new_\n```ts\nconst a = 1\n```\nsnake_case'

  expect(
    composerMarks(draft, commands)
      .map((segment) => segment.text)
      .join('')
  ).toBe(draft)
})
