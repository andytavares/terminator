import React from 'react'
import './HomeSkeleton.css'

/** Grey bars in the Home body's place while a view's code or data loads. */
export function HomeSkeleton(): React.JSX.Element {
  return (
    <div className="desk__body home-skeleton" role="status" aria-busy="true" aria-label="Loading">
      <div className="skeleton home-skeleton__bar home-skeleton__bar--title" />
      <div className="skeleton home-skeleton__bar" />
      <div className="skeleton home-skeleton__bar" />
      <div className="skeleton home-skeleton__bar home-skeleton__bar--short" />
    </div>
  )
}
