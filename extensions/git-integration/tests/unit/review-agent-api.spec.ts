// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockOn = vi.fn().mockReturnValue(() => {})

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(globalThis, {
    electronAPI: {
      extensionBridge: { invoke: vi.fn(), on: mockOn },
    },
  })
})

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'electronAPI')
})

describe('reviewAgentAPI bridge', () => {
  it('onEvent subscribes to review-agent:event and forwards the payload', async () => {
    const { reviewAgentAPI } = await import('../../src/api/review-agent')
    const cb = vi.fn()
    reviewAgentAPI.onEvent(cb)
    expect(mockOn).toHaveBeenCalledWith('review-agent:event', expect.any(Function))
    const handler = mockOn.mock.calls[0][1]
    handler({ run: { id: 'run-1' } })
    expect(cb).toHaveBeenCalledWith({ run: { id: 'run-1' } })
  })
})
