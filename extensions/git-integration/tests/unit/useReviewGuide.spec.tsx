import { beforeEach, describe, it, expect, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useReviewGuide } from '../../src/hooks/useReviewGuide'
import { reviewAgentAPI } from '../../src/api/review-agent'
import { largePr, roleChapter, smallPr } from './support/guide-fixtures'
import { buildPr } from './overview-fixtures'

vi.mock('../../src/api/review-agent', () => ({
  reviewAgentAPI: { settings: vi.fn(), guide: vi.fn() },
}))

beforeEach(() => {
  vi.mocked(reviewAgentAPI.settings).mockReset()
  vi.mocked(reviewAgentAPI.guide).mockReset()
  vi.mocked(reviewAgentAPI.settings).mockResolvedValue({ model: 'opus', guideText: true })
  vi.mocked(reviewAgentAPI.guide).mockResolvedValue({
    guide: {
      headSHA: 'abc123',
      sections: [{ id: 'chapter:core', why: 'Moves debounce into the store.' }],
    },
  })
})

describe('useReviewGuide', () => {
  it('makes no request for a pull request that fits one page', () => {
    const { result } = renderHook(() => useReviewGuide('/repo', smallPr(1)))
    expect(result.current.state).toBe('small')
    expect(reviewAgentAPI.settings).not.toHaveBeenCalled()
    expect(reviewAgentAPI.guide).not.toHaveBeenCalled()
  })

  it('asks for no whys when the guide text setting is off', async () => {
    vi.mocked(reviewAgentAPI.settings).mockResolvedValue({ model: 'opus', guideText: false })
    const { result } = renderHook(() => useReviewGuide('/repo', largePr(2)))
    await waitFor(() => expect(result.current.state).toBe('off'))
    expect(reviewAgentAPI.guide).not.toHaveBeenCalled()
  })

  it('is loading, then ready with a why per section', async () => {
    const { result } = renderHook(() => useReviewGuide('/repo', largePr(3)))
    expect(result.current.state).toBe('loading')
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(result.current.whys['chapter:core']).toBe('Moves debounce into the store.')
  })
})

describe('useReviewGuide — what is sent', () => {
  it('sends only the core and supporting sections', async () => {
    const pr = buildPr({
      number: 4,
      chapters: [roleChapter('core', 5), roleChapter('supporting', 1), roleChapter('test', 3)],
    })
    const { result } = renderHook(() => useReviewGuide('/repo', pr))
    await waitFor(() => expect(result.current.state).toBe('ready'))
    const sent = vi.mocked(reviewAgentAPI.guide).mock.calls[0][0]
    expect(sent.sections.map((s) => [s.id, s.role])).toEqual([
      ['chapter:core', 'core'],
      ['chapter:supporting', 'supporting'],
    ])
    expect(sent.sections[0].paths).toHaveLength(5)
  })
})

describe('useReviewGuide — requests', () => {
  it('shares one request between callers of the same pull request and head', async () => {
    const pr = largePr(5)
    const first = renderHook(() => useReviewGuide('/repo', pr))
    const second = renderHook(() => useReviewGuide('/repo', pr))
    await waitFor(() => expect(first.result.current.state).toBe('ready'))
    await waitFor(() => expect(second.result.current.state).toBe('ready'))
    expect(reviewAgentAPI.guide).toHaveBeenCalledTimes(1)
  })

  it('is an error when the guide answers with one', async () => {
    vi.mocked(reviewAgentAPI.guide).mockResolvedValue({ error: 'agent timed out' })
    const { result } = renderHook(() => useReviewGuide('/repo', largePr(6)))
    await waitFor(() => expect(result.current.state).toBe('error'))
  })

  it('is an error when the request fails', async () => {
    vi.mocked(reviewAgentAPI.guide).mockRejectedValue(new Error('bridge down'))
    const { result } = renderHook(() => useReviewGuide('/repo', largePr(7)))
    await waitFor(() => expect(result.current.state).toBe('error'))
  })

  it('asks again after the guide answered with an error', async () => {
    vi.mocked(reviewAgentAPI.guide).mockResolvedValueOnce({ error: 'agent timed out' })
    const pr = largePr(41)
    const first = renderHook(() => useReviewGuide('/repo', pr))
    await waitFor(() => expect(first.result.current.state).toBe('error'))
    const second = renderHook(() => useReviewGuide('/repo', pr))
    await waitFor(() => expect(second.result.current.state).toBe('ready'))
    expect(reviewAgentAPI.guide).toHaveBeenCalledTimes(2)
  })
})

describe('useReviewGuide — after the first answer', () => {
  it('hides a written guide once the setting goes off', async () => {
    const pr = largePr(42)
    const first = renderHook(() => useReviewGuide('/repo', pr))
    await waitFor(() => expect(first.result.current.state).toBe('ready'))
    vi.mocked(reviewAgentAPI.settings).mockResolvedValue({ model: 'opus', guideText: false })
    const second = renderHook(() => useReviewGuide('/repo', pr))
    await waitFor(() => expect(second.result.current.state).toBe('off'))
  })

  it('shows a guide written after the setting comes back on', async () => {
    vi.mocked(reviewAgentAPI.settings).mockResolvedValueOnce({ model: 'opus', guideText: false })
    const pr = largePr(43)
    const first = renderHook(() => useReviewGuide('/repo', pr))
    await waitFor(() => expect(first.result.current.state).toBe('off'))
    const second = renderHook(() => useReviewGuide('/repo', pr))
    await waitFor(() => expect(second.result.current.state).toBe('ready'))
  })
})

describe('useReviewGuide — requests it does not make', () => {
  it('asks nothing when no section is core or supporting', async () => {
    const pr = buildPr({ number: 44, chapters: [roleChapter('test', 9), roleChapter('docs', 3)] })
    const { result } = renderHook(() => useReviewGuide('/repo', pr))
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(reviewAgentAPI.guide).not.toHaveBeenCalled()
  })

  it('does not ask again after a call the bridge rejected', async () => {
    vi.mocked(reviewAgentAPI.guide).mockRejectedValue(new Error('channel is local-only'))
    const pr = largePr(45)
    const first = renderHook(() => useReviewGuide('/repo', pr))
    await waitFor(() => expect(first.result.current.state).toBe('error'))
    const second = renderHook(() => useReviewGuide('/repo', pr))
    await waitFor(() => expect(second.result.current.state).toBe('error'))
    expect(reviewAgentAPI.guide).toHaveBeenCalledTimes(1)
  })
})
