import React, { useState } from 'react'
import { Button, Kbd, LaneNote } from '@terminator/extension-ui'
import { Composer } from './Composer'
import { githubAPI } from '../../api/github'
import { usePrReviewStore } from '../../stores/pr-review.store'
import { choose } from '../text'
import { recordUsage } from '@terminator/extension-sdk/renderer'

interface NewCommentProps {
  repoRoot: string
  prNumber: number
  commitId: string
  path: string
  line: number
  startLine?: number
  side: 'LEFT' | 'RIGHT'
  initialBody?: string
  fromFindingId?: string | null
  onSubmitted: () => void
  onCancel: () => void
  onAskAgent: () => void
  onExplain: () => void
}

interface ReplyProps {
  repoRoot: string
  prNumber: number
  inReplyToId: number
  onSubmitted: () => void
  onCancel: () => void
}

type Props = NewCommentProps | ReplyProps

function isReply(p: Props): p is ReplyProps {
  return 'inReplyToId' in p
}

type AddDraft = ReturnType<typeof usePrReviewStore.getState>['addDraft']

async function sendReply(props: ReplyProps, body: string): Promise<void> {
  const result = await githubAPI.prCommentReply({
    repoRoot: props.repoRoot,
    prNumber: props.prNumber,
    inReplyToId: props.inReplyToId,
    body,
  })
  if ('error' in result) throw new Error((result as { error: string }).error)
}

/** A new comment waits as a draft until the review is submitted. */
function addCommentDraft(props: NewCommentProps, body: string, addDraft: AddDraft): void {
  addDraft(
    { repoRoot: props.repoRoot, prNumber: props.prNumber, headSHA: props.commitId },
    {
      id: crypto.randomUUID(),
      path: props.path,
      line: props.line,
      startLine: props.startLine ?? null,
      side: props.side,
      body,
      fromFindingId: props.fromFindingId ?? null,
    }
  )
}

function initialBodyOf(props: Props): string {
  if (isReply(props)) return ''
  return props.initialBody ?? ''
}

function useComposer(props: Props) {
  const [body, setBody] = useState(initialBodyOf(props))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const addDraft = usePrReviewStore((s) => s.addDraft)

  const sendComposedReply = async (replyProps: ReplyProps) => {
    setSubmitting(true)
    setError(null)
    try {
      await sendReply(replyProps, body)
      recordUsage('review-comment')
      replyProps.onSubmitted()
    } catch (e) {
      recordUsage('review-comment', { failed: true })
      setError(String(e))
    } finally {
      setSubmitting(false)
    }
  }
  const handleSubmit = async () => {
    if (!body.trim()) return
    if (isReply(props)) return sendComposedReply(props)
    addCommentDraft(props, body, addDraft)
    props.onSubmitted()
  }
  return { body, setBody, submitting, error, handleSubmit }
}

type ComposerState = ReturnType<typeof useComposer>

function linesLabel(props: NewCommentProps): string {
  if (props.startLine === undefined) return `line ${props.line}`
  return `lines ${props.startLine}–${props.line}`
}

function DraftHeading({ props }: { props: NewCommentProps }) {
  return (
    <span>
      Your draft · {linesLabel(props)}
      {props.fromFindingId && ' · edited from agent finding'}
    </span>
  )
}

function AgentActions({ props }: { props: NewCommentProps }) {
  return (
    <>
      <Button variant="ghost" size="sm" onClick={props.onExplain}>
        Explain
      </Button>
      <Button size="sm" onClick={props.onAskAgent}>
        Ask agent instead
      </Button>
    </>
  )
}

/** A new comment: your draft in your lane, with the agent one click away. */
function LineDraft({ props, state }: { props: NewCommentProps; state: ComposerState }) {
  return (
    <LaneNote lane="you" header={<DraftHeading props={props} />}>
      <Composer
        value={state.body}
        onChange={state.setBody}
        onSubmit={state.handleSubmit}
        submitLabel={
          <>
            Save draft <Kbd>⌘↵</Kbd>
          </>
        }
        hint="Saved as a draft. Teammates see it when you submit."
        onCancel={props.onCancel}
        actions={<AgentActions props={props} />}
      />
    </LaneNote>
  )
}

function ReplyBox({ props, state }: { props: ReplyProps; state: ComposerState }) {
  return (
    <Composer
      value={state.body}
      onChange={state.setBody}
      onSubmit={state.handleSubmit}
      submitLabel={choose(state.submitting, 'Submitting…', 'Reply')}
      hint="Posted to the thread now"
      onCancel={props.onCancel}
      busy={state.submitting}
      error={state.error}
    />
  )
}

export function CommentComposer(props: Props) {
  const state = useComposer(props)
  return (
    <div data-testid="composer">
      {isReply(props) && <ReplyBox props={props} state={state} />}
      {!isReply(props) && <LineDraft props={props} state={state} />}
    </div>
  )
}
