import React, { type JSX } from 'react'
import { reviewEffort, type PrSize } from '../../review/review-effort'
import './review-dashboard.css'

/** "High risk · ~12 min read", from the pull request's size. */
export function ReviewEffortText({ size }: { size: PrSize }): JSX.Element {
  const effort = reviewEffort(size)
  return (
    <span className="rd-effort">
      <span className="rd-risk" data-risk={effort.risk.toLowerCase()}>
        {effort.risk} risk
      </span>
      {' · '}
      <span>{effort.readingTime}</span>
    </span>
  )
}
