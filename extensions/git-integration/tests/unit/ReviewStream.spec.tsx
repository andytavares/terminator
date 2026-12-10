import React from 'react'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { ReviewStream, type StreamChapter } from '../../src/components/pr-review/ReviewStream'
import { reviewAgentAPI } from '../../src/api/review-agent'
import { largePr } from './support/guide-fixtures'
import type { PrReviewDetail } from '../../src/schemas/pr-review.schema'

vi.mock('../../src/api/review-agent', () => ({
  reviewAgentAPI: { settings: vi.fn(), guide: vi.fn() },
}))
vi.mock('../../src/components/pr-review/ReviewDiffPane', () => ({
  ReviewDiffPane: ({ file }: { file: { path: string } }) => <div>{file.path}</div>,
}))

beforeEach(() => {
  // Without IntersectionObserver every file section mounts at once.
  vi.stubGlobal('IntersectionObserver', undefined)
  vi.mocked(reviewAgentAPI.settings).mockResolvedValue({ model: 'opus', guideText: true })
  vi.mocked(reviewAgentAPI.guide).mockResolvedValue({
    guide: {
      headSHA: 'abc123',
      sections: [{ id: 'chapter:core', why: 'Moves debounce into the store.' }],
    },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function streamChapters(pr: PrReviewDetail): StreamChapter[] {
  return pr.chapters.map((chapter) => ({
    chapter,
    files: chapter.files,
    progress: { read: 0, total: chapter.files.length },
  }))
}

function renderStream(pr: PrReviewDetail) {
  const scrollRef = React.createRef<HTMLDivElement>()
  render(
    <ReviewStream
      repoRoot="/repo"
      pr={pr}
      chapters={streamChapters(pr)}
      band="stream"
      showChapterHeaders
      activePath={null}
      scrollTarget={null}
      scrollRef={scrollRef}
      onActivate={() => {}}
      onPrevFile={() => {}}
      onNextFile={() => {}}
    />
  )
}

describe('ReviewStream guide notes', () => {
  it('shows the why as a private agent note above the first file of a core section', async () => {
    renderStream(largePr(21))
    const note = await screen.findByRole('note')
    expect(within(note).getByText('Moves debounce into the store.')).toBeTruthy()
    expect(note.textContent).toContain('private')
    const text = screen.getByTestId('review-stream').textContent!
    expect(text.indexOf('Moves debounce')).toBeLessThan(text.indexOf('src/core-0.ts'))
  })

  it('shows a note for the core section only, not for the test section', async () => {
    renderStream(largePr(22))
    await screen.findByRole('note')
    await waitFor(() => expect(reviewAgentAPI.guide).toHaveBeenCalled())
    expect(screen.getAllByRole('note')).toHaveLength(1)
  })

  it('shows no note when the section has no why', async () => {
    vi.mocked(reviewAgentAPI.guide).mockResolvedValue({
      guide: { headSHA: 'abc123', sections: [{ id: 'chapter:core', why: null }] },
    })
    renderStream(largePr(23))
    await waitFor(() => expect(reviewAgentAPI.guide).toHaveBeenCalled())
    expect(screen.queryByRole('note')).toBeNull()
  })
})
