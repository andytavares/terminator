import { describe, it, expect } from 'vitest'
import { reviewEffort } from '../../src/review/review-effort'

function size(additions: number, deletions: number, fileCount: number) {
  return { additions, deletions, fileCount }
}

describe('reviewEffort — reading time', () => {
  it('reads an empty pull request in one minute, not zero', () => {
    expect(reviewEffort(size(0, 0, 0)).readingTime).toBe('~1 min read')
  })

  it('reads 40 changed lines in one minute', () => {
    expect(reviewEffort(size(30, 10, 1)).readingTime).toBe('~1 min read')
  })

  it('rounds 41 changed lines up to two minutes', () => {
    expect(reviewEffort(size(31, 10, 1)).readingTime).toBe('~2 min read')
  })

  it('reads a 12,000-line pull request in 300 minutes', () => {
    expect(reviewEffort(size(10_000, 2_000, 400)).readingTime).toBe('~300 min read')
  })
})

describe('reviewEffort — risk', () => {
  it.each([
    ['an empty pull request', 'Low', size(0, 0, 0)],
    ['100 lines in 5 files, the top of Low', 'Low', size(80, 20, 5)],
    ['101 lines', 'Medium', size(81, 20, 5)],
    ['a sixth file', 'Medium', size(10, 0, 6)],
    ['400 lines in 20 files, the top of Medium', 'Medium', size(300, 100, 20)],
    ['401 lines', 'High', size(301, 100, 20)],
    ['a 21st file', 'High', size(10, 0, 21)],
    ['a 12,000-line pull request', 'High', size(10_000, 2_000, 400)],
  ])('grades %s as %s', (_name, grade, pr) => {
    expect(reviewEffort(pr).risk).toBe(grade)
  })
})
