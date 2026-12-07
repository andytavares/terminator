import { describe, it, expect } from 'vitest'

import type { AgentCommand } from '../../../../src/components/agent/fold-updates'
import { commandHint, commandsMatching } from '../../../../src/components/agent/slash-menu'

const commands: AgentCommand[] = [
  {
    name: 'at:research',
    description: 'Turn a brief into a design document',
    hint: 'brief or path',
  },
  { name: 'compact', description: 'Clear history but keep a summary', hint: null },
]

describe('commandsMatching', () => {
  it.each([
    ['/', ['at:research', 'compact']],
    ['/At:R', ['at:research']],
    ['/c', ['compact']],
    ['/x', []],
    ['/compact ', []],
    ['compact', []],
    [' /compact', []],
  ])('for the draft %j lists %j', (draft, names) => {
    expect(commandsMatching(draft, commands).map((command) => command.name)).toEqual(names)
  })
})

describe('commandHint', () => {
  it.each([
    ['/at:research ', '/at:research brief or path'],
    ['/at:research', null],
    ['/at:research docs/brief.md', null],
    ['/compact ', null],
    ['/unknown ', null],
  ])('for the draft %j shows %j', (draft, hint) => {
    expect(commandHint(draft, commands)).toBe(hint)
  })
})
