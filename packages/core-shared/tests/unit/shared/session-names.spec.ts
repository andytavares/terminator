import { describe, it, expect } from 'vitest'
import { isGoodName, quickName } from '../../../src/session-names'

describe('quickName, from a link', () => {
  it.each([
    ['review https://github.com/andytavares/terminator/pull/490 please', 'PR #490'],
    ['https://github.com/andytavares/terminator/issues/12', 'Issue #12'],
    ['what does https://www.anthropic.com/news/claude say', 'anthropic.com'],
    ['read https://docs.github.com/en/actions', 'docs.github.com'],
  ])('names %j as %j', (prompt, name) => {
    expect(quickName(prompt)).toBe(name)
  })

  it('never names a prompt that starts with a link "http"', () => {
    expect(quickName('https://example.org/a/b?c=d fix the header')).not.toMatch(/http/i)
  })
})

describe('quickName, from words', () => {
  it('drops filler and keeps the first three words that carry meaning, in sentence case', () => {
    expect(quickName('Hey, can you please look at the flaky login test in CI')).toBe(
      'Flaky login test'
    )
  })

  it('cuts at a word so the name stays within 32 characters', () => {
    const name = quickName('internationalisation responsibilities reorganisation')
    expect(name).toBe('Internationalisation')
    expect(name.length).toBeLessThanOrEqual(32)
  })

  it('names the prompt from what is left after pasted content is stripped', () => {
    const prompt =
      'fix this crash <pasted_content id="1">TypeError: undefined is not a function</pasted_content id="1">'
    expect(quickName(prompt)).toBe('Fix this crash')
  })

  it.each([[''], ['   '], ['can you help me please']])('gives "Chat" for %j', (prompt) => {
    expect(quickName(prompt)).toBe('Chat')
  })
})

describe('isGoodName', () => {
  it('accepts a two-word reply, trimmed of quotes, backticks and a trailing period', () => {
    expect(isGoodName(' "`Flaky login test`." ')).toBe('Flaky login test')
  })

  it('refuses a reply of four words', () => {
    expect(isGoodName('Fix the flaky login')).toBeNull()
  })

  it('accepts 32 characters and refuses 33', () => {
    expect(isGoodName('Abcdefghijklmnop Qrstuvwxyzabcdef')).toBeNull()
    expect(isGoodName('Abcdefghijklmno Qrstuvwxyzabcdef')).toBe('Abcdefghijklmno Qrstuvwxyzabcdef')
  })

  it('refuses an empty reply', () => {
    expect(isGoodName(' "" ')).toBeNull()
  })
})
