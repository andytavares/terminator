import React, { useState } from 'react'
import { MessageSquare } from 'lucide-react'
import { Button, Kbd } from '@terminator/extension-ui'
import type {
  AgentQuestionField,
  AgentQuestionsAsk,
  AgentQuestionsContent,
} from '../../../../core-shared/src/types/index'
import './QuestionsBand.css'

type Value = string | string[]

interface FieldProps {
  field: AgentQuestionField
  value: Value
  onChange: (value: Value) => void
}

interface ChoiceCardProps {
  field: AgentQuestionField
  choice: AgentQuestionField['choices'][number]
  picked: boolean
  onPick: (on: boolean) => void
}

/** A choice as a card: the native radio or checkbox, its title and its hint. */
function ChoiceCard({ field, choice, picked, onPick }: ChoiceCardProps): React.JSX.Element {
  return (
    <label className={`questions-band__choice${picked ? ' questions-band__choice--picked' : ''}`}>
      <span className="questions-band__choice-title">
        <input
          type={field.input === 'one' ? 'radio' : 'checkbox'}
          name={field.key}
          value={choice.value}
          checked={picked}
          onChange={(event) => onPick(event.target.checked)}
        />
        {choice.title}
      </span>
      {choice.description && (
        <span className="questions-band__choice-hint">{choice.description}</span>
      )}
    </label>
  )
}

function OneChoice({ field, value, onChange }: FieldProps): React.JSX.Element {
  return (
    <div className="questions-band__choices">
      {field.choices.map((choice) => (
        <ChoiceCard
          key={choice.value}
          field={field}
          choice={choice}
          picked={value === choice.value}
          onPick={() => onChange(choice.value)}
        />
      ))}
    </div>
  )
}

function ManyChoices({ field, value, onChange }: FieldProps): React.JSX.Element {
  const picked = Array.isArray(value) ? value : []
  const toggle = (choice: string, on: boolean): void =>
    onChange(on ? [...picked, choice] : picked.filter((item) => item !== choice))
  return (
    <div className="questions-band__choices">
      {field.choices.map((choice) => (
        <ChoiceCard
          key={choice.value}
          field={field}
          choice={choice}
          picked={picked.includes(choice.value)}
          onPick={(on) => toggle(choice.value, on)}
        />
      ))}
    </div>
  )
}

function FieldInput(props: FieldProps): React.JSX.Element {
  const { field, value, onChange } = props
  if (field.input === 'one') return <OneChoice {...props} />
  if (field.input === 'many') return <ManyChoices {...props} />
  return (
    <span className="questions-band__reply">
      <input
        className="tmui-input"
        aria-label={field.title ?? field.key}
        placeholder={field.description ?? 'Reply in your own words'}
        value={typeof value === 'string' ? value : ''}
        onChange={(event) => onChange(event.target.value)}
      />
      <span aria-hidden="true">
        <Kbd>R</Kbd>
      </span>
    </span>
  )
}

const isTextBox = (target: EventTarget): boolean =>
  target instanceof HTMLTextAreaElement ||
  (target instanceof HTMLInputElement && target.type === 'text')

/** R, outside a text box, moves focus to the first free-text field, so the reply starts empty. */
function focusReplyOnR(event: React.KeyboardEvent<HTMLElement>): void {
  const plain = !event.metaKey && !event.ctrlKey && !event.altKey
  if (event.key.toLowerCase() !== 'r' || !plain || isTextBox(event.target)) return
  const reply = event.currentTarget.querySelector<HTMLInputElement>('.questions-band__reply input')
  if (reply === null) return
  event.preventDefault()
  reply.focus()
}

/** A question's header and text above its choices; a text field names itself. */
function QuestionField(props: FieldProps): React.JSX.Element {
  const { field } = props
  const asked = field.input !== 'text'
  return (
    <div className="questions-band__field">
      {asked && field.title && (
        <span className="questions-band__label">
          {field.title}
          {field.input === 'many' && <small>Pick any</small>}
        </span>
      )}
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

function QuestionsHeader({
  ask,
  answered,
}: {
  ask: AgentQuestionsAsk
  answered: number
}): React.JSX.Element {
  return (
    <div className="questions-band__header">
      <MessageSquare aria-hidden />
      <strong>{ask.message}</strong>
      <span className="questions-band__count">
        {answered} of {ask.fields.length} answered
      </span>
    </div>
  )
}

function QuestionsActions({
  onSend,
  onSkip,
}: {
  onSend: () => void
  onSkip: () => void
}): React.JSX.Element {
  return (
    <div className="questions-band__actions">
      <Button variant="primary" onClick={onSend}>
        Send answers <Kbd>⌘↵</Kbd>
      </Button>
      <Button variant="ghost" className="questions-band__skip" onClick={onSkip}>
        Skip
      </Button>
    </div>
  )
}

interface QuestionsBandProps {
  ask: AgentQuestionsAsk
  onAnswer: (content: AgentQuestionsContent | null) => void
}

/** An agent's questions: Send answers (or Cmd+Enter) sends them, Skip declines them, and R
 *  goes to the free-text field when the agent gave one. */
export function QuestionsBand({ ask, onAnswer }: QuestionsBandProps): React.JSX.Element {
  const [values, setValues] = useState<Record<string, Value>>({})
  const answered = Object.keys(contentOf(values)).length
  const send = (): void => onAnswer(contentOf(values))
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) send()
    focusReplyOnR(event)
  }
  return (
    <div
      role="group"
      aria-label={ask.message}
      className="agent-ask agent-ask--questions"
      onKeyDown={onKeyDown}
    >
      <QuestionsHeader ask={ask} answered={answered} />
      {ask.fields.map((field) => (
        <QuestionField
          key={field.key}
          field={field}
          value={values[field.key] ?? ''}
          onChange={(value) => setValues((current) => ({ ...current, [field.key]: value }))}
        />
      ))}
      <QuestionsActions onSend={send} onSkip={() => onAnswer(null)} />
    </div>
  )
}
