import { describe, it, expect } from 'vitest'
import { visiblePr } from '../../src/review/visible-pr'
import type { PrChangedFile, PrReviewDetail } from '../../src/schemas/pr-review.schema'
import { partialFake } from '../../../../packages/test-support/src/fakes'

function file(path: string, role: PrChangedFile['role'] = 'core'): PrChangedFile {
  return partialFake<PrChangedFile>({ path, role })
}

const OFF = {
  ownedOnly: false,
  hideGenerated: false,
  hideRead: false,
  viewedPaths: new Set<string>(),
}

const PR = partialFake<PrReviewDetail>({
  ownedPaths: ['web/app.tsx', 'web/util.ts'],
  chapters: [
    { id: 'web', files: [file('web/app.tsx'), file('web/util.ts')] },
    { id: 'api', files: [file('api/main.py')] },
  ] as PrReviewDetail['chapters'],
})

function pathsOf(pr: PrReviewDetail): string[] {
  return pr.chapters.flatMap((c) => c.files.map((f) => f.path))
}

describe('visiblePr', () => {
  it('shows every file when the owned-only filter is off', () => {
    expect(pathsOf(visiblePr(PR, OFF))).toEqual(['web/app.tsx', 'web/util.ts', 'api/main.py'])
  })

  it('keeps only the files the viewer owns, and drops a chapter left empty', () => {
    const shown = visiblePr(PR, { ...OFF, ownedOnly: true })
    expect(pathsOf(shown)).toEqual(['web/app.tsx', 'web/util.ts'])
    expect(shown.chapters.map((c) => c.id)).toEqual(['web'])
  })

  it('shows all files when the viewer owns none, rather than an empty review', () => {
    const none = { ...PR, ownedPaths: [] }
    expect(pathsOf(visiblePr(none, { ...OFF, ownedOnly: true }))).toHaveLength(3)
  })
})

const MIXED = partialFake<PrReviewDetail>({
  ownedPaths: [],
  chapters: [
    { id: 'src', files: [file('src/a.ts'), file('src/b.ts')] },
    { id: 'gen', files: [file('pnpm-lock.yaml', 'generated')] },
  ] as PrReviewDetail['chapters'],
})

describe('visiblePr — hide generated and hide read', () => {
  it('drops generated files, and the chapter they leave empty', () => {
    const shown = visiblePr(MIXED, { ...OFF, hideGenerated: true })
    expect(pathsOf(shown)).toEqual(['src/a.ts', 'src/b.ts'])
    expect(shown.chapters.map((c) => c.id)).toEqual(['src'])
  })

  it('drops the files already read', () => {
    const shown = visiblePr(MIXED, { ...OFF, hideRead: true, viewedPaths: new Set(['src/a.ts']) })
    expect(pathsOf(shown)).toEqual(['src/b.ts', 'pnpm-lock.yaml'])
  })

  it('applies every filter that is on', () => {
    const shown = visiblePr(MIXED, {
      ...OFF,
      hideGenerated: true,
      hideRead: true,
      viewedPaths: new Set(['src/a.ts']),
    })
    expect(pathsOf(shown)).toEqual(['src/b.ts'])
  })

  it('shows every file when the read filter would hide them all, rather than an empty review', () => {
    const allRead = new Set(['src/a.ts', 'src/b.ts', 'pnpm-lock.yaml'])
    expect(
      pathsOf(visiblePr(MIXED, { ...OFF, hideRead: true, viewedPaths: allRead }))
    ).toHaveLength(3)
  })
})
