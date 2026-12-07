import { describe, it, expect } from 'vitest'
import { promptBranch, semanticBranch } from '../../../src/home/branch-name'

describe('semanticBranch', () => {
  it.each([
    ['feat/retry-uploads', 'feat/retry-uploads'],
    ['  `fix/Login Crash`\nbecause it crashes', 'fix/login-crash'],
    ['"feat/add-dark-mode."', 'feat/add-dark-mode'],
  ])('accepts %j as %j', (text, name) => {
    expect(semanticBranch(text)).toBe(name)
  })

  it.each(['', 'retry uploads', 'chore/tidy-up', 'feat/', 'feat/' + 'a'.repeat(60)])(
    'rejects %j',
    (text) => {
      expect(semanticBranch(text)).toBeNull()
    }
  )
})

describe('promptBranch', () => {
  it('uses the first four words in kebab case', () => {
    expect(promptBranch('Fix the flaky   Login test, please!')).toBe('prompt/fix-the-flaky-login')
  })

  it('keeps a short prompt whole', () => {
    expect(promptBranch('Tidy up')).toBe('prompt/tidy-up')
  })

  it('has a name for a prompt with no words', () => {
    expect(promptBranch('!!!')).toBe('prompt/work')
  })

})

describe('promptBranch with a link or a slash command', () => {
  it.each([
    [
      '/at:research https://linear.app/klaviyo/issue/AIE-2198/autobahns-github-access-stops',
      'prompt/aie-2198',
    ],
    ['look at https://linear.app/klaviyo/issue/DEP-7 today', 'prompt/dep-7'],
    ['review https://klaviyo.atlassian.net/browse/PLAT-431 now', 'prompt/plat-431'],
  ])('names %j after its issue key', (prompt, name) => {
    expect(promptBranch(prompt)).toBe(name)
  })

  it('drops a URL that is not an issue and uses the first four words', () => {
    expect(promptBranch('read https://example.com/docs/page then fix the build')).toBe(
      'prompt/read-then-fix-the'
    )
  })

  it('drops a leading slash command', () => {
    expect(promptBranch('/review the login flow today')).toBe('prompt/the-login-flow-today')
  })

  it('has a name for a slash command on its own', () => {
    expect(promptBranch('/at:research')).toBe('prompt/work')
  })
})
