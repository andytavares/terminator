import { buildPr, makeFile } from '../overview-fixtures'
import type { Chapter, FileRole, PrReviewDetail } from '../../../src/schemas/pr-review.schema'

/** A chapter of `fileCount` files (15 changed lines each) in one role, with the id the app gives it. */
export function roleChapter(role: FileRole, fileCount: number): Chapter {
  return {
    id: `chapter:${role}`,
    name: role,
    status: 'not-started',
    role,
    files: Array.from({ length: fileCount }, (_, index) => ({
      ...makeFile(`src/${role}-${index}.ts`),
      role,
    })),
  }
}

/** A pull request of 120 changed lines (a core and a test chapter): over the page band. */
export function largePr(number: number): PrReviewDetail {
  return buildPr({ number, chapters: [roleChapter('core', 5), roleChapter('test', 3)] })
}

/** A pull request of 30 changed lines: one page. */
export function smallPr(number: number): PrReviewDetail {
  return buildPr({ number, chapters: [roleChapter('core', 2)] })
}
