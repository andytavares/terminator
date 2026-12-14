import React, { useMemo } from 'react'
import { PanelRightClose } from 'lucide-react'
import { IconButton } from '@terminator/extension-ui'
import { useEditorStore } from '../stores/editor.store'
import { currentHeadingIndex, parseOutline, type OutlineHeading } from '../editor/outline'
import { recordUsage } from '@terminator/extension-sdk/renderer'

interface NoteOutlineProps {
  /** Called with the heading's document offset when one is clicked. */
  onSelect: (pos: number) => void
  /** Dismisses the panel. Whoever owns that state also owns the way back in. */
  onClose: () => void
}

/**
 * The open note's headings, nested by level, in the right rail.
 *
 * Depth is relative to the note's shallowest heading rather than absolute, so a
 * note whose top level is `##` — which is most of them, since the title is
 * usually the first `#` and often omitted — does not open with every entry
 * indented past the panel edge.
 */
export function NoteOutline({ onSelect, onClose }: NoteOutlineProps): React.JSX.Element {
  const bodyDraft = useEditorStore((s) => s.bodyDraft)
  const headings = useMemo(() => parseOutline(bodyDraft), [bodyDraft])

  return (
    <div className="notepad-outline" role="navigation" aria-label="Outline">
      <div className="notepad-outline__header">
        <span className="notepad-outline__title">On this page</span>
        <span className="notepad-outline__count">{headings.length}</span>
        <IconButton icon={PanelRightClose} label="Close outline" size="sm" onClick={onClose} />
      </div>

      {headings.length === 0 ? (
        <div className="notepad-outline__empty">No headings yet</div>
      ) : (
        <OutlineItems headings={headings} onSelect={onSelect} />
      )}
    </div>
  )
}

interface OutlineItemsProps {
  headings: OutlineHeading[]
  onSelect: (pos: number) => void
}

function OutlineItems({ headings, onSelect }: OutlineItemsProps): React.JSX.Element {
  const readingPos = useEditorStore((s) => s.readingPos)
  const setReadingPos = useEditorStore((s) => s.setReadingPos)
  const topLevel = Math.min(...headings.map((h) => h.level))
  const current = currentHeadingIndex(headings, readingPos)
  return (
    <div className="notepad-outline__items">
      {headings.map((heading, index) => (
        <button
          key={heading.from}
          className={
            index === current
              ? 'notepad-outline__item notepad-outline__item--current'
              : 'notepad-outline__item'
          }
          aria-current={index === current ? 'location' : undefined}
          style={{ ['--outline-depth' as string]: heading.level - topLevel }}
          title={heading.text}
          onClick={() => {
            recordUsage('outline')
            setReadingPos(heading.from)
            onSelect(heading.from)
          }}
        >
          {heading.text}
        </button>
      ))}
    </div>
  )
}
