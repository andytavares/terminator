import { describe, it, expect } from 'vitest'
import {
  changedFolders,
  foldersNotice,
  normalizedFolders,
  valueToRestore,
} from '../../../../src/agents/acp/agent-folders'

const mode = (currentValue: string) => ({
  id: 'mode',
  name: 'Mode',
  currentValue,
  options: [
    { value: 'auto', name: 'Auto' },
    { value: 'default', name: 'Default' },
  ],
})

describe('normalizedFolders', () => {
  it('drops repeats and the working folder', () => {
    expect(normalizedFolders('/work', ['/a', '/work', '/a', '/b'])).toEqual(['/a', '/b'])
  })
})

describe('changedFolders', () => {
  it('names the folders added and removed', () => {
    expect(changedFolders(['/a', '/b'], ['/b', '/c'])).toEqual({ added: ['/c'], removed: ['/a'] })
  })
})

describe('foldersNotice', () => {
  it('joins several names with commas and "and"', () => {
    expect(foldersNotice(['a', 'b', 'c'], [])).toBe(
      '\n\na, b and c added. The agent keeps this conversation and can now work there too.'
    )
  })

  it('speaks of the additions when folders were also removed', () => {
    expect(foldersNotice(['a'], ['b'])).toContain('a added.')
  })

  it('says only a removal when nothing was added', () => {
    expect(foldersNotice([], ['a', 'b'])).toBe(
      '\n\na and b removed. The agent keeps this conversation.'
    )
  })

  it('says nothing when nothing changed', () => {
    expect(foldersNotice([], [])).toBeNull()
  })
})

describe('valueToRestore', () => {
  it('answers the value the conversation had when the agent holds another', () => {
    expect(valueToRestore(mode('default'), [mode('auto')])).toBe('default')
  })

  it('answers null when the values are the same', () => {
    expect(valueToRestore(mode('auto'), [mode('auto')])).toBeNull()
  })

  it('answers null when the agent no longer offers the value or the option', () => {
    const narrowed = { ...mode('auto'), options: [{ value: 'auto', name: 'Auto' }] }
    expect(valueToRestore(mode('default'), [narrowed])).toBeNull()
    expect(valueToRestore(mode('default'), [])).toBeNull()
  })
})
