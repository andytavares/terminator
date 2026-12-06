import { useEffect } from 'react'
import { reviewAgentAPI } from '../../api/review-agent'
import type { PrReviewDetail } from '../../schemas/pr-review.schema'
import type { AgentRun, AgentScope } from '../../schemas/review-agent.schema'
import { choose } from '../text'

export type AgentRequestKind = 'review' | 'explain' | 'ask'
export type AgentModel = 'sonnet' | 'opus'

export function fileName(path: string | null): string {
  if (!path) return ''
  const parts = path.split('/')
  return parts[parts.length - 1]
}

const SCOPE_LABEL: Record<AgentScope['kind'], (scope: AgentScope) => string> = {
  lines: (scope) => `lines ${scope.startLine}–${scope.endLine}`,
  hunk: (scope) => `this hunk (lines ${scope.startLine}–${scope.endLine})`,
  file: (scope) => fileName(scope.path),
  chapter: (scope) => `chapter ${scope.chapter}`,
  pr: () => 'this PR',
}

export function scopeLabel(scope: AgentScope): string {
  return SCOPE_LABEL[scope.kind]?.(scope) ?? ''
}

export function scopeKeyOf(scope: AgentScope | null): string | null {
  if (!scope) return null
  return JSON.stringify(scope)
}

export interface AgentRunRequest {
  repoRoot: string
  pr: PrReviewDetail
  scope: AgentScope
  request: AgentRequestKind
  question: string
  model: AgentModel
}

/** Starts an agent run on the PR head; undefined when the agent started none. */
export async function requestAgentRun(ask: AgentRunRequest): Promise<AgentRun | undefined> {
  const { repoRoot, pr } = ask
  const result = await reviewAgentAPI.start({
    repoRoot,
    prNumber: pr.number,
    headSHA: pr.headSHA,
    baseRefName: pr.baseRefName,
    title: pr.title,
    body: pr.body,
    scope: ask.scope,
    request: ask.request,
    question: choose(ask.request === 'ask', ask.question, null),
    model: ask.model,
  })
  return (result as { run?: AgentRun } | undefined)?.run
}

/** The run model from the agent's settings; the caller keeps its value when they cannot be read. */
export function useDefaultModel(setModel: (model: AgentModel) => void): void {
  useEffect(() => {
    reviewAgentAPI
      .settings()
      .then((res) => {
        const model = (res as { model?: string } | undefined)?.model
        if (model === 'opus' || model === 'sonnet') setModel(model)
      })
      .catch(() => {
        // Settings are a convenience default; the caller keeps its current value.
      })
  }, [setModel])
}
