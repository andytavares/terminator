import type { Chapter, PrChangedFile, PrReviewDetail } from '../schemas/pr-review.schema.js'

export interface PrFilters {
  ownedOnly: boolean
  hideGenerated: boolean
  hideRead: boolean
  /** The files the reviewer has marked read; only hideRead uses it. */
  viewedPaths: ReadonlySet<string>
}

/** `chapters` keeping the files `keep` accepts, without the chapters left empty; when that would
 *  leave nothing, all of them, so a filter never blanks the review. */
function keepingFiles(chapters: Chapter[], keep: (file: PrChangedFile) => boolean) {
  const kept = chapters
    .map((c) => ({ ...c, files: c.files.filter(keep) }))
    .filter((c) => c.files.length > 0)
  return kept.length > 0 ? kept : chapters
}

/** The PR as the reviewer chose to see it: without the files the filters they turned on drop. */
export function visiblePr(pr: PrReviewDetail, filters: PrFilters): PrReviewDetail {
  const owned = new Set(pr.ownedPaths)
  const passesFilters = (file: PrChangedFile) =>
    (!filters.ownedOnly || owned.has(file.path)) &&
    !(filters.hideGenerated && file.role === 'generated') &&
    !(filters.hideRead && filters.viewedPaths.has(file.path))
  const anyFilter = filters.ownedOnly || filters.hideGenerated || filters.hideRead
  return anyFilter ? { ...pr, chapters: keepingFiles(pr.chapters, passesFilters) } : pr
}
