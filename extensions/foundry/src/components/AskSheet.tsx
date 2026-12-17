import React from 'react'

// The question is the page: work that waits on you leads with what it asks,
// on the Ask colour, and what it holds sits under the question.
export function AskSheet({
  question,
  children,
}: {
  readonly question: string
  readonly children: React.ReactNode
}): React.JSX.Element {
  return (
    <article className="fdry-ask-sheet">
      <h2 className="fdry-ask-sheet__question">{question}</h2>
      {children}
    </article>
  )
}
