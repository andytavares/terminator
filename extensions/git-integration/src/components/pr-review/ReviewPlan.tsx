import React, { useId } from 'react'
import { ArrowRight, Sparkles } from 'lucide-react'
import { StateTag } from '@terminator/extension-ui'
import { plural } from '@terminator/extension-sdk'
import type { Chapter } from '../../schemas/pr-review.schema'
import type { ReviewGuide } from '../../hooks/useReviewGuide'
import { choose, splitPath } from '../text'
import { isQuietRole } from '../../review/file-roles'
import { ReadTick } from './ReadTick'
import './review-plan.css'
import './review-layout.css'

interface Props {
  chapters: Chapter[]
  guide: ReviewGuide
  viewedFiles: Set<string>
  onStartAt: (chapterId: string) => void
}

const SHOWN_FILE_NAMES = 3

function totalLines(chapter: Chapter): number {
  return chapter.files.reduce((sum, f) => sum + f.additions + f.deletions, 0)
}

function fileNamesOf(chapter: Chapter): string {
  const names = chapter.files.slice(0, SHOWN_FILE_NAMES).map((f) => splitPath(f.path).name)
  const hidden = chapter.files.length - SHOWN_FILE_NAMES
  return names.join(', ') + choose(hidden > 0, ` +${hidden}`, '')
}

function addedLines(chapter: Chapter): number {
  return chapter.files.reduce((sum, f) => sum + f.additions, 0)
}

/** "+120 −4": the lines a chapter adds and removes. */
function changedLinesText(chapter: Chapter): string {
  const added = addedLines(chapter)
  return `+${added} −${totalLines(chapter) - added}`
}

interface LineCounts {
  added: number
  removed: number
}

function countLines(chapters: Chapter[]): LineCounts {
  const files = chapters.flatMap((chapter) => chapter.files)
  return {
    added: files.reduce((sum, f) => sum + f.additions, 0),
    removed: files.reduce((sum, f) => sum + f.deletions, 0),
  }
}

function linesText({ added, removed }: LineCounts): string {
  return `+${added} −${removed}`
}

/** "+A −D implementation", and "· +T −U total*" when tests, docs or generated files add lines. */
function PlanLines({ chapters }: { chapters: Chapter[] }) {
  const implementation = countLines(chapters.filter((chapter) => !isQuietRole(chapter.role)))
  const total = countLines(chapters)
  const differs = total.added !== implementation.added || total.removed !== implementation.removed
  return (
    <span>
      {linesText(implementation)} implementation{' '}
      {differs && (
        <span title="The total includes tests, docs and generated files.">
          · {linesText(total)} total*
        </span>
      )}
    </span>
  )
}

function ChangeBar({ chapter, largest }: { chapter: Chapter; largest: number }) {
  const added = addedLines(chapter)
  const removed = totalLines(chapter) - added
  return (
    <span className="review-plan__bar" aria-hidden="true">
      <b className="review-plan__bar-added" style={{ width: `${(added / largest) * 100}%` }} />
      <b className="review-plan__bar-removed" style={{ width: `${(removed / largest) * 100}%` }} />
    </span>
  )
}

function filesText(fileCount: number): string {
  return `${fileCount} ${plural(fileCount, 'file')}`
}

interface AccessibleTextProps {
  chapter: Chapter
  labelId: string
  descriptionId: string
}

/** What a screen reader hears for a row: its name, then the facts the sighted columns show. */
function RowAccessibleText({ chapter, labelId, descriptionId }: AccessibleTextProps) {
  return (
    <>
      <span id={labelId} className="pr-visually-hidden">
        Start here: {chapter.name}
      </span>
      <span id={descriptionId} className="pr-visually-hidden">
        {filesText(chapter.files.length)}, {changedLinesText(chapter)} lines
      </span>
    </>
  )
}

/** The chapter's name and file names, with its summary line under them when it has one. */
function ChapterName({ chapter, titleId }: { chapter: Chapter; titleId: string }) {
  return (
    <span className="review-plan__name">
      <span id={titleId} className="review-plan__title">
        {chapter.name}
        <small>{fileNamesOf(chapter)}</small>
      </span>
      {chapter.summary && (
        <span className="review-plan__summary" data-testid="chapter-summary">
          {chapter.summary}
        </span>
      )}
    </span>
  )
}

function PlanRow({ chapter, read, largest, titleId, onStartAt }: RowProps) {
  // Named by a hidden label, not aria-label: the icon-tooltip installer shows any aria-label
  // that the visible text lacks, which put a tooltip under every row.
  const labelId = useId()
  const descriptionId = useId()
  return (
    <button
      type="button"
      className="review-plan__row"
      aria-labelledby={labelId}
      aria-describedby={descriptionId}
      onClick={() => onStartAt(chapter.id)}
    >
      <RowAccessibleText chapter={chapter} labelId={labelId} descriptionId={descriptionId} />
      <ReadTick read={read} total={chapter.files.length} />
      <ChapterName chapter={chapter} titleId={titleId} />
      <span className="review-plan__files">{filesText(chapter.files.length)}</span>
      <span className="review-plan__change">
        <ChangeBar chapter={chapter} largest={largest} />
        <span className="review-plan__start">
          Start here <ArrowRight aria-hidden="true" />
        </span>
      </span>
      <span className="review-plan__lines">{changedLinesText(chapter)}</span>
    </button>
  )
}

interface RowProps {
  chapter: Chapter
  /** Files of the chapter already read. */
  read: number
  largest: number
  /** The id of the row's title, which names its group. */
  titleId: string
  onStartAt: (chapterId: string) => void
}

interface WhyProps {
  chapter: Chapter
  guide: ReviewGuide
  onStartAt: (chapterId: string) => void
}

/** What the guide says of a section: the agent's text, "Writing…" while it works, or "No summary". */
function WhyText({ chapter, guide }: Omit<WhyProps, 'onStartAt'>) {
  if (guide.state === 'loading') return <span className="review-plan__muted">Writing…</span>
  const why = guide.state === 'ready' ? guide.whys[chapter.id] : null
  if (!why) return <span className="review-plan__muted">No summary</span>
  return <span className="review-plan__why-text">{why}</span>
}

/** The agent's why under a core or supporting row, with a link to start reading at its first file. */
function PlanWhy({ chapter, guide, onStartAt }: WhyProps) {
  return (
    <div className="review-plan__why">
      <StateTag state="neutral" label="agent · private" icon={Sparkles} />
      <WhyText chapter={chapter} guide={guide} />
      <button type="button" className="review-plan__link" onClick={() => onStartAt(chapter.id)}>
        Start at {splitPath(chapter.files[0].path).name}
      </button>
    </div>
  )
}

function hasGuideText(chapter: Chapter, guide: ReviewGuide): boolean {
  return !isQuietRole(chapter.role) && guide.state !== 'small' && guide.state !== 'off'
}

function PlanItem(props: Omit<RowProps, 'titleId'> & { guide: ReviewGuide }) {
  const { chapter, guide, onStartAt } = props
  const titleId = useId()
  return (
    <div
      className="review-plan__item"
      role="group"
      aria-labelledby={titleId}
      data-quiet={isQuietRole(chapter.role) ? 'true' : undefined}
    >
      <PlanRow {...props} titleId={titleId} />
      {hasGuideText(chapter, guide) && (
        <PlanWhy chapter={chapter} guide={guide} onStartAt={onStartAt} />
      )}
    </div>
  )
}

export function ReviewPlan({ chapters, guide, viewedFiles, onStartAt }: Props) {
  const headingId = useId()
  if (chapters.length === 0) return null
  const largest = Math.max(1, ...chapters.map(totalLines))
  return (
    <section className="review-plan" aria-labelledby={headingId}>
      <header className="review-plan__heading">
        <h2 id={headingId}>Review guide</h2>
        <span>
          {chapters.length} {plural(chapters.length, 'section')}
        </span>
        <PlanLines chapters={chapters} />
      </header>
      <div className="review-plan__rows">
        {chapters.map((chapter) => (
          <PlanItem
            key={chapter.id}
            chapter={chapter}
            guide={guide}
            read={chapter.files.filter((file) => viewedFiles.has(file.path)).length}
            largest={largest}
            onStartAt={onStartAt}
          />
        ))}
      </div>
    </section>
  )
}
