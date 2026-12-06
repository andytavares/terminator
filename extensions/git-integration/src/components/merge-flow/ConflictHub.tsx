import React from 'react'
import { ArrowRight, RotateCcw, X } from 'lucide-react'
import { Button, IconButton, StateTag } from '@terminator/extension-ui'
import { useMergeFlowStore } from '../../stores/merge-flow.store'
import type { ConflictFile, ConflictSession } from '../../schemas/merge-flow.schema'
import { plural } from '@terminator/extension-sdk'
import { choose, splitPath } from '../text'

interface Props {
  onSelectFile: (fileIndex: number) => void
  onStartOver?: () => void
  onExit?: () => void
}

function isFileResolved(file: ConflictFile): boolean {
  return file.resolvedCount >= file.conflictCount
}

/** Files with the most conflicts left first; resolved files sink to the end. */
function hardestFirst(files: ConflictFile[]): ConflictFile[] {
  const left = (file: ConflictFile) => file.conflictCount - file.resolvedCount
  return [...files].sort((a, b) => left(b) - left(a))
}

function sessionBranchNames(session: ConflictSession): { ours: string; theirs: string } {
  const fallback = choose(session.isRebase, 'upstream', 'incoming')
  return { ours: session.oursBranch ?? 'HEAD', theirs: session.theirsBranch ?? fallback }
}

/** "3 conflicts in 2 files block the merge", or that none are left. */
function BlockingState({ session }: { session: ConflictSession }) {
  const remaining = session.totalConflicts - session.totalResolved
  if (remaining <= 0) {
    return (
      <span className="conflict-hub__state conflict-hub__state--ready">
        <span className="conflict-hub__dot conflict-hub__dot--ready" aria-hidden="true" />
        All conflicts resolved — ready to commit.
      </span>
    )
  }
  const files = session.files.filter((file) => !isFileResolved(file)).length
  return (
    <span className="conflict-hub__state">
      <span className="conflict-hub__dot" aria-hidden="true" />
      {remaining} {plural(remaining, 'conflict')} in {files} {plural(files, 'file')} block the merge
    </span>
  )
}

function StartButton({ session, hub }: { session: ConflictSession; hub: Props }) {
  const next = hardestFirst(session.files).find((file) => !isFileResolved(file))
  if (!next) return null
  return (
    <Button variant="primary" onClick={() => hub.onSelectFile(session.files.indexOf(next))}>
      Start with {splitPath(next.filePath).name}
    </Button>
  )
}

function DecisionBar({ session, hub }: { session: ConflictSession; hub: Props }) {
  const branches = sessionBranchNames(session)
  return (
    <div className="conflict-hub__bar">
      <h2 className="conflict-hub__title">Resolve conflicts</h2>
      <span className="conflict-hub__branches">
        {branches.theirs}
        <ArrowRight aria-hidden="true" className="conflict-hub__branch-arrow" />
        {branches.ours}
      </span>
      {session.isRebase && <span className="conflict-hub__rebase-badge">rebase</span>}
      <BlockingState session={session} />
      <span className="conflict-hub__grow" />
      {hub.onStartOver && session.totalResolved > 0 && (
        <Button
          variant="ghost"
          icon={RotateCcw}
          onClick={hub.onStartOver}
          title="Reset all resolutions and start over"
        >
          Start over
        </Button>
      )}
      <StartButton session={session} hub={hub} />
      {hub.onExit && <IconButton icon={X} label="Exit merge flow" onClick={hub.onExit} />}
    </div>
  )
}

function Stat(props: { value: string; label: string }) {
  return (
    <div className="conflict-hub__stat" role="group" aria-label={props.label}>
      <b className="conflict-hub__stat-value">{props.value}</b>
      <span className="conflict-hub__stat-label">{props.label}</span>
    </div>
  )
}

function resolvedPercent(session: ConflictSession): number {
  if (session.totalConflicts <= 0) return 0
  return Math.round((session.totalResolved / session.totalConflicts) * 100)
}

function ProgressRow({ session }: { session: ConflictSession }) {
  const estimatedMin = Math.max(1, Math.ceil(session.totalConflicts * 0.75))
  return (
    <div className="conflict-hub__progress">
      <Stat value={`${session.totalResolved} of ${session.totalConflicts}`} label="resolved" />
      <Stat value={`about ${estimatedMin} min`} label="estimated" />
      <div className="conflict-hub__progress-bar">
        <div
          className="conflict-hub__progress-fill"
          style={{ width: `${resolvedPercent(session)}%` }}
        />
      </div>
    </div>
  )
}

interface FileRowProps {
  file: ConflictFile
  index: number
  isFirst: boolean
  branches: { ours: string; theirs: string }
  isRebase: boolean
  onSelectFile: (i: number) => void
}

function FileStateTag({ file }: { file: ConflictFile }) {
  if (isFileResolved(file)) return <StateTag state="ready" label="Resolved" />
  const remaining = file.conflictCount - file.resolvedCount
  return <StateTag state="blocking" label={`${remaining} ${plural(remaining, 'conflict')}`} />
}

function FileInfo({ row }: { row: FileRowProps }) {
  const { file, branches, isRebase } = row
  const { dir, name } = splitPath(file.filePath)
  // In a rebase, ours is the branch being rebased onto: the incoming side.
  const [yours, incoming] = choose(
    isRebase,
    [branches.theirs, branches.ours],
    [branches.ours, branches.theirs]
  )
  return (
    <div className="conflict-hub__file-info">
      <span className="conflict-hub__file-path">
        <span className="conflict-hub__file-dir">{dir}</span>
        <span className="conflict-hub__file-name">{name}</span>
      </span>
      <span className="conflict-hub__file-sides">
        <span className="conflict-hub__side conflict-hub__side--you">Yours: {yours}</span>
        <span className="conflict-hub__side conflict-hub__side--people">Incoming: {incoming}</span>
      </span>
      {file.conflictDescription && (
        <span className="conflict-hub__file-desc">{file.conflictDescription}</span>
      )}
    </div>
  )
}

function ConflictFileRow(props: FileRowProps) {
  const resolved = isFileResolved(props.file)
  const rowClass = choose(resolved, ' conflict-hub__file-row--resolved', '')
  const dotClass = choose(resolved, ' conflict-hub__dot--ready', '')
  return (
    <div data-testid="conflict-file-row" className={`conflict-hub__file-row${rowClass}`}>
      <span className={`conflict-hub__dot${dotClass}`} aria-hidden="true" />
      <FileInfo row={props} />
      <FileStateTag file={props.file} />
      <Button
        size="sm"
        variant={choose(props.isFirst, 'primary', 'secondary')}
        onClick={() => props.onSelectFile(props.index)}
      >
        {choose(resolved, 'Open', 'Resolve')}
      </Button>
    </div>
  )
}

function FileList({ session, hub }: { session: ConflictSession; hub: Props }) {
  const branches = sessionBranchNames(session)
  const files = hardestFirst(session.files)
  const first = files.find((file) => !isFileResolved(file))
  return (
    <div className="conflict-hub__list">
      <div className="conflict-hub__list-head">
        Files <span className="conflict-hub__list-order">hardest first</span>
      </div>
      {files.map((file) => (
        <ConflictFileRow
          key={file.filePath}
          file={file}
          index={session.files.indexOf(file)}
          isFirst={file === first}
          branches={branches}
          isRebase={session.isRebase}
          onSelectFile={hub.onSelectFile}
        />
      ))}
    </div>
  )
}

export function ConflictHub(props: Props) {
  const session = useMergeFlowStore((s) => s.session)
  if (!session) return null
  return (
    <div className="conflict-hub">
      <DecisionBar session={session} hub={props} />
      <ProgressRow session={session} />
      <FileList session={session} hub={props} />
    </div>
  )
}
