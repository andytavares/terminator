import React from 'react'
import type { Chapter } from '../../schemas/pr-review.schema'
import type { HunkProgress } from '../../review/review-layout'
import { currentAttr } from './file-rows'
import { ReadTick } from './ReadTick'
import { isQuietRole } from '../../review/file-roles'

interface Props {
  chapters: Chapter[]
  /** Each chapter's read hunks, by chapter id. */
  progress: Record<string, HunkProgress>
  activeId: string | null
  onSelectChapter: (id: string) => void
}

interface ChapterRowProps {
  chapter: Chapter
  progress: HunkProgress
  isCurrent: boolean
  onSelect: () => void
}

function ChapterRow(props: ChapterRowProps) {
  const { chapter, progress, isCurrent } = props
  return (
    <button
      type="button"
      aria-label={`${chapter.name}, ${progress.read} of ${progress.total} hunks read`}
      aria-current={currentAttr(isCurrent)}
      className="chapter-nav-header"
      data-quiet={isQuietRole(chapter.role) ? 'true' : undefined}
      onClick={props.onSelect}
    >
      <ReadTick read={progress.read} total={progress.total} />
      <span className="chapter-nav-main">
        <span className="chapter-nav-name" title={chapter.name}>
          {chapter.name}
        </span>
        {chapter.summary && <span className="chapter-nav-summary">{chapter.summary}</span>}
      </span>
      <span className="chapter-nav-meta">
        {progress.read}/{progress.total}
      </span>
    </button>
  )
}

/** The chapter rail: every chapter with its read hunks; picking one opens it. */
export function ChapterNav({ chapters, progress, activeId, onSelectChapter }: Props) {
  return (
    <nav aria-label="PR chapters" className="chapter-nav">
      {chapters.map((chapter) => (
        <section key={chapter.id} className="chapter-nav-group">
          <ChapterRow
            chapter={chapter}
            progress={progress[chapter.id] ?? { read: 0, total: 0 }}
            isCurrent={chapter.id === activeId}
            onSelect={() => onSelectChapter(chapter.id)}
          />
        </section>
      ))}
    </nav>
  )
}
