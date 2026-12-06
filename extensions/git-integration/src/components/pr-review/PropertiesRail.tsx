import React, { useEffect, useState } from 'react'
import { Copy } from 'lucide-react'
import { IconButton, RelativeTime } from '@terminator/extension-ui'
import type { PrReviewDetail } from '../../schemas/pr-review.schema'
import { insightsPending, overviewSignals, type Signal } from './overview-signals'
import { IssueRefList } from './IssueRefs'
import './properties-rail.css'

const COPIED_MILLISECONDS = 1500

function SignalRows({ signal }: { signal: Signal }) {
  return (
    <>
      <dt title={signal.source}>{signal.label}</dt>
      <dd className={`pr-rail-signal--${signal.tone}`} title={signal.source}>
        <span className="pr-rail-signal-value">{signal.value}</span>
        {signal.detail !== null && <small>{signal.detail}</small>}
      </dd>
    </>
  )
}

function SignalDetails({ pr }: { pr: PrReviewDetail }) {
  return (
    <>
      {insightsPending(pr) && (
        <>
          <dt>Signals</dt>
          <dd className="pr-rail-pending">Analysing this PR…</dd>
        </>
      )}
      {overviewSignals(pr).map((signal) => (
        <SignalRows key={signal.kind} signal={signal} />
      ))}
    </>
  )
}

function CopyBranchButton({ branch }: { branch: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return undefined
    const timer = setTimeout(() => setCopied(false), COPIED_MILLISECONDS)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = () => {
    navigator.clipboard
      .writeText(branch)
      .then(() => setCopied(true))
      .catch(() => {})
  }
  return (
    <>
      <IconButton icon={Copy} label="Copy branch name" onClick={copy} />
      {copied && <small>Copied</small>}
    </>
  )
}

function openedOn(openedAt: string): string {
  return new Date(openedAt).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function LinkedIssues({ pr }: { pr: PrReviewDetail }) {
  const issueRefs = pr.issueRefs ?? []
  if (issueRefs.length === 0) return <small>No linked issues</small>
  return <IssueRefList issueRefs={issueRefs} />
}

function BranchDetails({ pr }: { pr: PrReviewDetail }) {
  return (
    <>
      <dt>Branch</dt>
      <dd>
        <code>{pr.headRefName}</code>
        <CopyBranchButton branch={pr.headRefName} />
      </dd>
      <dt>Into</dt>
      <dd>
        <code>{pr.baseRefName}</code>
      </dd>
    </>
  )
}

function OpenedDetails({ pr }: { pr: PrReviewDetail }) {
  return (
    <>
      <dt>Opened</dt>
      <dd>
        {openedOn(pr.openedAt)}
        <small>
          <RelativeTime value={pr.openedAt} />
        </small>
      </dd>
    </>
  )
}

export function PropertiesRail({ pr }: { pr: PrReviewDetail }) {
  return (
    <aside className="pr-rail" aria-label="Pull request details">
      <h2 className="pr-rail-heading">About this change</h2>
      <dl className="pr-rail-details">
        <SignalDetails pr={pr} />
        <dt>Author</dt>
        <dd>{pr.author}</dd>
        <BranchDetails pr={pr} />
        <OpenedDetails pr={pr} />
        <dt>Head</dt>
        <dd>
          <code>{pr.headSHA.slice(0, 7)}</code>
        </dd>
        <dt>Linked issues</dt>
        <dd>
          <LinkedIssues pr={pr} />
        </dd>
      </dl>
    </aside>
  )
}
