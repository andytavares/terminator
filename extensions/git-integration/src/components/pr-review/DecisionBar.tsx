import React from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { IconButton } from '@terminator/extension-ui'
import './review-header.css'

export interface DecisionBarProps {
  title: string
  /** Left out on a screen that is not about one pull request, like the conflict hub. */
  prNumber?: number
  /** StateTags: what blocks the merge and what needs attention, as dot plus words. */
  states: React.ReactNode
  /** "feature/x → main" */
  branch?: string
  onBack?: () => void
  backLabel?: string
  /** Ask agent, the primary action and the ⋯ menu, in that order. */
  actions: React.ReactNode
  onClose?: () => void
  closeLabel?: string
}

/** Tier 1 of every review screen: what to decide, shared by the overview and the review. */
export function DecisionBar(props: DecisionBarProps): React.JSX.Element {
  return (
    <header className="rh-row" role="region" aria-label="Decision bar">
      {props.onBack && (
        <IconButton icon={ArrowLeft} label={props.backLabel ?? 'Back'} onClick={props.onBack} />
      )}
      <h1 className="rh-title tmui-truncate">
        {props.title}
        {props.prNumber !== undefined && <span className="rh-num"> #{props.prNumber}</span>}
      </h1>
      <div className="rh-states">{props.states}</div>
      <div className="rh-spacer" />
      {props.branch && <code className="rh-branch">{props.branch}</code>}
      <div className="rh-actions">{props.actions}</div>
      {props.onClose && (
        <IconButton icon={X} label={props.closeLabel ?? 'Close'} onClick={props.onClose} />
      )}
    </header>
  )
}
