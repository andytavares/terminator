import React, { useState } from 'react'
import { Button, SegmentedControl } from '@terminator/extension-ui'
import { useShallow } from 'zustand/react/shallow'
import { useReviewUiStore } from '../../stores/review-ui.store'
import type { PrReviewDetail } from '../../schemas/pr-review.schema'
import type { AgentScope } from '../../schemas/review-agent.schema'
import {
  requestAgentRun,
  scopeKeyOf,
  scopeLabel,
  useDefaultModel,
  type AgentModel,
  type AgentRequestKind,
} from './agent-ask'
import './agent-panel.css'

interface Props {
  repoRoot: string
  pr: PrReviewDetail
  /** The file open in the diff, which the form can narrow a run to. */
  currentFilePath: string | null
  onStarted: () => void
}

const SCOPE_DESCRIPTION: Record<AgentScope['kind'], string> = {
  lines: 'selection',
  hunk: 'hunk',
  file: 'file',
  chapter: 'chapter',
  pr: 'whole PR',
}

const REQUEST_OPTIONS = [
  { value: 'review', label: 'Review' },
  { value: 'explain', label: 'Explain' },
  { value: 'ask', label: 'Ask…' },
] as const

const MODEL_OPTIONS = [
  { value: 'sonnet', label: 'Sonnet' },
  { value: 'opus', label: 'Opus' },
] as const

const SCOPE_CHOICES = [
  { value: 'file', label: 'This file' },
  { value: 'pr', label: 'Whole PR' },
] as const

function useAskForm(initialRequest: AgentRequestKind) {
  const [request, setRequest] = useState<AgentRequestKind>(initialRequest)
  const [question, setQuestion] = useState('')
  const [model, setModel] = useState<AgentModel>('sonnet')
  useDefaultModel(setModel)
  return { request, setRequest, question, setQuestion, model, setModel }
}

type AskForm = ReturnType<typeof useAskForm>

/** Switches a PR or file scope between the open file and the whole PR; a selection has no choice. */
function ScopeChoice(props: { scope: AgentScope; currentFilePath: string | null; form: AskForm }) {
  const { scope, currentFilePath, form } = props
  const openAgentPanel = useReviewUiStore((s) => s.openAgentPanel)
  if ((scope.kind !== 'pr' && scope.kind !== 'file') || !currentFilePath) return null
  const selectScope = (kind: 'file' | 'pr') =>
    openAgentPanel({ ...scope, kind, path: kind === 'file' ? currentFilePath : null }, form.request)
  return (
    <SegmentedControl
      label="Scope"
      size="sm"
      options={[...SCOPE_CHOICES]}
      value={scope.kind}
      onChange={selectScope}
    />
  )
}

function ModelRow({ form, onRun }: { form: AskForm; onRun: () => void }) {
  return (
    <div className="ap-model-row">
      <span className="ap-note">Model</span>
      <SegmentedControl
        label="Model"
        size="sm"
        options={[...MODEL_OPTIONS]}
        value={form.model}
        onChange={form.setModel}
      />
      <span className="ap-sp" />
      <Button variant="primary" size="sm" onClick={onRun}>
        Run
      </Button>
    </div>
  )
}

function AskQuestionField({ form }: { form: AskForm }) {
  if (form.request !== 'ask') return null
  return (
    <textarea
      className="ap-question"
      placeholder="Ask a question about this scope…"
      value={form.question}
      onChange={(e) => form.setQuestion(e.target.value)}
    />
  )
}

interface ScopedFormProps extends Props {
  scope: AgentScope
  initialRequest: AgentRequestKind
}

/** Run: starts the agent on the form's choices; a run started is stored and the form closes. */
function useRunAsk(props: ScopedFormProps, form: AskForm) {
  const upsertAgentRun = useReviewUiStore((s) => s.upsertAgentRun)
  return async () => {
    const { repoRoot, pr, scope } = props
    const { request, question, model } = form
    const started = await requestAgentRun({ repoRoot, pr, scope, request, question, model })
    if (!started) return
    upsertAgentRun(started)
    props.onStarted()
  }
}

function ScopedAskForm(props: ScopedFormProps) {
  const { scope } = props
  const form = useAskForm(props.initialRequest)
  const run = useRunAsk(props, form)
  return (
    <div className="ap-ask">
      <h5>Ask about {scopeLabel(scope)}</h5>
      <p className="ap-note">
        Scope: {SCOPE_DESCRIPTION[scope.kind]} · reads the PR head in a private worktree
      </p>
      <ScopeChoice scope={scope} currentFilePath={props.currentFilePath} form={form} />
      <SegmentedControl
        label="Request"
        size="sm"
        options={[...REQUEST_OPTIONS]}
        value={form.request}
        onChange={form.setRequest}
      />
      <AskQuestionField form={form} />
      <ModelRow form={form} onRun={() => void run()} />
    </div>
  )
}

/** The decision bar's "Ask agent" form: scope, request, model and Run, for the asked scope. */
export function AskAgentForm(props: Props) {
  const { scope, request } = useReviewUiStore(
    useShallow((s) => ({ scope: s.agentPanelScope, request: s.agentPanelRequest }))
  )
  if (!scope) return null
  // A new scope or request starts the form afresh.
  const target = `${scopeKeyOf(scope)}\u0000${request}`
  return <ScopedAskForm key={target} {...props} scope={scope} initialRequest={request} />
}
