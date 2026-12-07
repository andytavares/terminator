import React, { useState } from 'react'
import { Button, Checkbox } from '@terminator/extension-ui'
import type {
  AgentQuestionField,
  AgentQuestionsAsk,
  AgentQuestionsContent,
} from '../../../../core-shared/src/types/index'

type Value = string | string[]

interface FieldProps {
  field: AgentQuestionField
  value: Value
  onChange: (value: Value) => void
}

function OneChoice({ field, value, onChange }: FieldProps): React.JSX.Element {
  return (
    <ul className="agent-ask__choices">
      {field.choices.map((choice) => (
        <li key={choice.value}>
          <Button
            variant={value === choice.value ? 'primary' : 'secondary'}
            aria-pressed={value === choice.value}
            onClick={() => onChange(value === choice.value ? '' : choice.value)}
          >
            {choice.title}
          </Button>
          {choice.description && <span className="agent-ask__hint">{choice.description}</span>}
        </li>
      ))}
    </ul>
  )
}

function ManyChoices({ field, value, onChange }: FieldProps): React.JSX.Element {
  const picked = Array.isArray(value) ? value : []
  const toggle = (choice: string, on: boolean): void =>
    onChange(on ? [...picked, choice] : picked.filter((item) => item !== choice))
  return (
    <ul className="agent-ask__choices">
      {field.choices.map((choice) => (
        <li key={choice.value}>
          <label className="agent-ask__choice">
            <Checkbox
              checked={picked.includes(choice.value)}
              label={choice.title}
              onChange={(on) => toggle(choice.value, on)}
            />
            {choice.title}
          </label>
          {choice.description && <span className="agent-ask__hint">{choice.description}</span>}
        </li>
      ))}
    </ul>
  )
}

function FieldInput(props: FieldProps): React.JSX.Element {
  const { field, value, onChange } = props
  if (field.input === 'one') return <OneChoice {...props} />
  if (field.input === 'many') return <ManyChoices {...props} />
  return (
    <input
      className="tmui-input"
      aria-label={field.title ?? field.key}
      placeholder={field.description ?? undefined}
      value={typeof value === 'string' ? value : ''}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

/** A question's header and text above its choices; a text field names itself. */
function QuestionField(props: FieldProps): React.JSX.Element {
  const { field } = props
  const asked = field.input !== 'text'
  return (
    <div className="agent-ask__field">
      {asked && field.title && <span className="agent-ask__title">{field.title}</span>}
      {asked && field.description && <span>{field.description}</span>}
      <FieldInput {...props} />
    </div>
  )
}

/** The fields that hold an answer: a choice, a ticked box or some text. */
function contentOf(values: Record<string, Value>): AgentQuestionsContent {
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) =>
      Array.isArray(value) ? value.length > 0 : value.trim() !== ''
    )
  )
}

/** An agent's questions: Submit sends the answers, Skip declines them. */
export function QuestionsBand({
  ask,
  onAnswer,
}: {
  ask: AgentQuestionsAsk
  onAnswer: (content: AgentQuestionsContent | null) => void
}): React.JSX.Element {
  const [values, setValues] = useState<Record<string, Value>>({})
  return (
    <div role="group" aria-label={ask.message} className="agent-ask agent-ask--questions">
      <strong>{ask.message}</strong>
      {ask.fields.map((field) => (
        <QuestionField
          key={field.key}
          field={field}
          value={values[field.key] ?? ''}
          onChange={(value) => setValues((current) => ({ ...current, [field.key]: value }))}
        />
      ))}
      <div className="agent-ask__options">
        <Button variant="primary" onClick={() => onAnswer(contentOf(values))}>
          Submit
        </Button>
        <Button onClick={() => onAnswer(null)}>Skip</Button>
      </div>
    </div>
  )
}
