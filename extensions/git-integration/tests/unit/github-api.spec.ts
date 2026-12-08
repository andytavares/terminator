// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockInvoke = vi.fn().mockResolvedValue({})

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(globalThis, {
    electronAPI: {
      extensionBridge: { invoke: mockInvoke },
    },
  })
})

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'electronAPI')
})

describe('githubAPI bridge — sends refresh only when the caller asks for one', () => {
  it('sends refresh only when the caller asks for one', async () => {
    const { githubAPI } = await import('../../src/api/github')
    await githubAPI.accessibleRepos()
    await githubAPI.accessibleRepos(true)
    expect(mockInvoke.mock.calls).toStrictEqual([
      ['github:accessible-repos', {}],
      ['github:accessible-repos', { refresh: true }],
    ])
  })
})

describe('githubAPI bridge — leaves nodeId out of a batch viewed mark when the PR has none', () => {
  it('leaves nodeId out of a batch viewed mark when the PR has none', async () => {
    const { githubAPI } = await import('../../src/api/github')
    await githubAPI.filesViewedSet({
      repoRoot: '/repo',
      prNumber: 211,
      paths: ['a.ts'],
      viewed: false,
    })
    expect(mockInvoke.mock.calls).toStrictEqual([
      [
        'github:files-viewed-set',
        { repoRoot: '/repo', prNumber: 211, paths: ['a.ts'], viewed: false },
      ],
    ])
  })
})
