import React from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReviewPlan } from '../../src/components/pr-review/ReviewPlan'
import { makeFile } from './overview-fixtures'
import type { ReviewGuide } from '../../src/hooks/useReviewGuide'
import type { Chapter, PrChangedFile } from '../../src/schemas/pr-review.schema'

function file(path: string): PrChangedFile {
  return makeFile(path)
}

type ChapterFields = Pick<Chapter, 'id' | 'name' | 'files' | 'summary'>

function chapter(fields: ChapterFields): Chapter {
  return { ...fields, status: 'not-started', role: 'core' }
}

const chapters: Chapter[] = [
  chapter({
    id: 'c1',
    name: 'Settings store and debounce',
    summary: 'Changes markViewed and viewAll',
    files: [file('src/a/store.ts')],
  }),
  chapter({
    id: 'c2',
    name: 'Panel layout',
    files: ['one', 'two', 'three', 'four', 'five'].map((n) => file(`src/${n}.tsx`)),
  }),
]

const noGuide: ReviewGuide = { state: 'small', whys: {} }

function renderPlan(props: Partial<React.ComponentProps<typeof ReviewPlan>> = {}) {
  return render(
    <ReviewPlan
      guide={noGuide}
      viewedFiles={new Set()}
      chapters={chapters}
      onStartAt={() => {}}
      {...props}
    />
  )
}

describe('ReviewPlan', () => {
  it('renders a row per chapter with its name and changed lines, and no risk or minutes', () => {
    renderPlan()
    const row = screen.getByRole('button', { name: /Start here: Settings store and debounce/ })
    expect(row.textContent).toContain('+10 −5')
    expect(row.textContent).toContain('store.ts')
    expect(row.textContent).not.toMatch(/risk|min$/i)
  })

  it('shows the first three file names and the rest as a count', () => {
    renderPlan()
    const row = screen.getByRole('button', { name: /Start here: Panel layout/ })
    expect(row.textContent).toContain('+2')
    expect(row.textContent).not.toContain('four.tsx')
    expect(row.textContent).toContain('5 files')
  })
})

describe('ReviewPlan — read ticks', () => {
  it('ticks each row with the same read tick as the chapter rail', () => {
    render(
      <ReviewPlan
        guide={noGuide}
        viewedFiles={new Set(['src/a/store.ts', 'src/one.tsx'])}
        chapters={chapters}
        onStartAt={() => {}}
      />
    )
    const tick = (name: RegExp) =>
      within(screen.getByRole('button', { name })).getByRole('img').getAttribute('aria-label')
    expect(tick(/Start here: Settings store/)).toBe('Read')
    expect(tick(/Start here: Panel layout/)).toBe('Partly read')
  })
})

describe('ReviewPlan (continued)', () => {
  it('starts at the chapter whose row is clicked', async () => {
    const user = userEvent.setup()
    const started: string[] = []
    render(
      <ReviewPlan
        guide={noGuide}
        viewedFiles={new Set()}
        chapters={chapters}
        onStartAt={(id) => started.push(id)}
      />
    )
    await user.click(screen.getByRole('button', { name: /Start here: Panel layout/ }))
    expect(started).toEqual(['c2'])
  })
})

describe('ReviewPlan rows and headings', () => {
  it('describes each row by its file count and changed lines', () => {
    renderPlan()
    const row = screen.getByRole('button', {
      name: /Start here: Panel layout/,
      description: '5 files, +50 −25 lines',
    })
    expect(row).toBeTruthy()
  })

  it('titles the plan with a level 2 heading', () => {
    renderPlan()
    expect(screen.getByRole('heading', { level: 2, name: 'Review guide' })).toBeTruthy()
  })

  it('renders nothing without chapters', () => {
    const { container } = render(
      <ReviewPlan guide={noGuide} viewedFiles={new Set()} chapters={[]} onStartAt={() => {}} />
    )
    expect(container.innerHTML).toBe('')
  })

  it('counts the chapters in the heading line', () => {
    renderPlan()
    expect(screen.getByText('2 sections')).toBeTruthy()
  })
})

describe('ReviewPlan chapter summary', () => {
  it("shows a chapter's summary line under its name", () => {
    renderPlan()
    const row = screen.getByRole('button', { name: /Start here: Settings store and debounce/ })
    expect(within(row).getByText('Changes markViewed and viewAll')).toBeTruthy()
  })

  it('shows no summary line for a chapter without one', () => {
    renderPlan()
    const row = screen.getByRole('button', { name: /Start here: Panel layout/ })
    expect(within(row).queryByTestId('chapter-summary')).toBeNull()
  })
})

const testChapter: Chapter = {
  ...chapter({
    id: 'c3',
    name: 'Tests',
    files: [{ ...file('src/a/store.spec.ts'), role: 'test' }],
  }),
  role: 'test',
}

function renderGuide(guide: ReviewGuide, onStartAt: (id: string) => void = () => {}) {
  render(
    <ReviewPlan
      guide={guide}
      viewedFiles={new Set()}
      chapters={[...chapters, testChapter]}
      onStartAt={onStartAt}
    />
  )
}

const rowOf = (name: RegExp) => screen.getByRole('group', { name })

describe('ReviewPlan implementation lines', () => {
  it('counts the lines of core and supporting files, and marks the total when it differs', () => {
    renderGuide(noGuide)
    expect(screen.getByText(/\+60 −30 implementation/)).toBeTruthy()
    expect(screen.getByTitle(/tests, docs and generated/i).textContent).toBe('· +70 −35 total*')
  })

  it('shows no total when every file is implementation', () => {
    renderPlan()
    expect(screen.getByText(/\+60 −30 implementation/)).toBeTruthy()
    expect(screen.queryByTitle(/tests, docs and generated/i)).toBeNull()
  })
})

describe('ReviewPlan agent text', () => {
  const ready: ReviewGuide = {
    state: 'ready',
    whys: { c1: 'Moves debounce into the store.', c2: null, c3: 'Not shown for tests.' },
  }

  it('shows the why of a core row as private agent text', () => {
    renderGuide(ready)
    const row = rowOf(/^Settings store and debounce/)
    expect(within(row).getByText('Moves debounce into the store.')).toBeTruthy()
    expect(within(row).getByText('agent · private')).toBeTruthy()
  })

  it('shows No summary for a core row the agent left out', () => {
    renderGuide(ready)
    expect(within(rowOf(/^Panel layout/)).getByText('No summary')).toBeTruthy()
  })

  it('shows No summary on every core row when the guide errored', () => {
    renderGuide({ state: 'error', whys: {} })
    expect(screen.getAllByText('No summary')).toHaveLength(2)
  })

  it('shows Writing while the guide loads', () => {
    renderGuide({ state: 'loading', whys: {} })
    expect(screen.getAllByText('Writing…')).toHaveLength(2)
  })
})

describe('ReviewPlan agent text when there is none', () => {
  it('shows no agent text when the pull request fits one page', () => {
    renderGuide({ state: 'small', whys: {} })
    expect(screen.queryByText('agent · private')).toBeNull()
    expect(screen.queryByText('No summary')).toBeNull()
  })

  it('shows No summary on every core row when the guide text setting is off', () => {
    renderGuide({ state: 'off', whys: {} })
    expect(screen.getAllByText('No summary')).toHaveLength(2)
  })
})

describe('ReviewPlan quiet rows', () => {
  const ready: ReviewGuide = {
    state: 'ready',
    whys: { c1: 'Moves debounce into the store.', c2: null, c3: 'Not shown for tests.' },
  }

  it('shows no agent text on a test row, and dims it', () => {
    renderGuide(ready)
    const row = rowOf(/^Tests/)
    expect(within(row).queryByText('Not shown for tests.')).toBeNull()
    expect(within(row).queryByText('No summary')).toBeNull()
    expect(row.getAttribute('data-quiet')).toBe('true')
    expect(row.textContent).toContain('store.spec.ts')
    expect(row.textContent).toContain('1 file')
  })

  it('does not dim a core row', () => {
    renderGuide(ready)
    expect(rowOf(/^Panel layout/).getAttribute('data-quiet')).toBeNull()
  })

  it('starts at the section whose Start at button is clicked', async () => {
    const started: string[] = []
    renderGuide(ready, (id) => started.push(id))
    await userEvent.click(screen.getByRole('button', { name: 'Start at store.ts' }))
    expect(started).toEqual(['c1'])
  })
})
