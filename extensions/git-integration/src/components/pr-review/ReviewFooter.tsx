import React from 'react'
import { CircleHelp } from 'lucide-react'
import { IconButton } from '@terminator/extension-ui'
import { plural } from '@terminator/extension-sdk'
import './review-footer.css'
import './review-layout.css'

export interface ReviewFooterProps {
  readCount: number
  totalFiles: number
  onOpenShortcuts: () => void
  /** The verdict: drafts, summary and the three verdict buttons. */
  children?: React.ReactNode
}

function readPercent(readCount: number, totalFiles: number): string {
  if (totalFiles <= 0) return '0%'
  return `${(readCount / totalFiles) * 100}%`
}

/** The one place to finish a review: read progress, then the verdict, on one line. */
export function ReviewFooter(props: ReviewFooterProps) {
  const { readCount, totalFiles } = props
  return (
    <div className="rf-bar">
      <IconButton icon={CircleHelp} label="Keyboard shortcuts" onClick={props.onOpenShortcuts} />
      <span className="rf-position">
        {`${readCount} of ${totalFiles} ${plural(totalFiles, 'file')} read`}
      </span>
      <span
        role="progressbar"
        aria-label="Files read"
        aria-valuemin={0}
        aria-valuemax={totalFiles}
        aria-valuenow={readCount}
        className="rf-progress"
        style={{ '--read': readPercent(readCount, totalFiles) } as React.CSSProperties}
      />
      {props.children}
    </div>
  )
}
