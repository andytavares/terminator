import React, { useId } from 'react'
import type { ChoicePrompt } from '../../../core-shared/src/types'

interface Props {
  /** Where the agent asks from, as workspace / branch. */
  place: string
  prompt: ChoicePrompt
  onAnswer: (number: number) => void
}

/** An agent's numbered question, answered by one tap on a choice. */
export function MobileAskSheet({ place, prompt, onAnswer }: Props) {
  const questionId = useId()
  return (
    <section className="mobile-ask" aria-labelledby={questionId}>
      <p className="mobile-ask__place">{place}</p>
      <p id={questionId} className="mobile-ask__question">
        {prompt.question}
      </p>
      <div className="mobile-ask__answers">
        {prompt.options.map((option) => (
          <button
            key={option.number}
            type="button"
            className="mobile-ask__answer"
            onClick={() => onAnswer(option.number)}
          >
            <kbd className="mobile-ask__number">{option.number}</kbd> {option.label}
          </button>
        ))}
      </div>
    </section>
  )
}
