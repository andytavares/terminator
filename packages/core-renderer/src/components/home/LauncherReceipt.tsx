import React, { useState } from 'react'
import { Pencil } from 'lucide-react'
import { Button, Kbd } from '@terminator/extension-ui'
import { describeRepeat } from '../../../../core-shared/src/recurrence'
import { branchOf, worktreeFolder } from './start-work'
import { onceAt, runLabel, runTime, upcomingRuns, type WhenValue } from './WhenChoices'
import { repeatRefusal, scheduleProblem, type Launcher, type LauncherView } from './use-launcher'

const Mono = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <span className="start-work__mono">{children}</span>
)

/** "today at 22:28", "tomorrow at 09:00", or the date. */
function onceWords(when: WhenValue): string {
  const at = onceAt(when)
  const day = new Date().toLocaleDateString('sv-SE')
  const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString('sv-SE')
  const name =
    when.date === day ? 'today' : when.date === tomorrow ? 'tomorrow' : runLabel(at).slice(0, -6)
  return `${name} at ${when.time}`
}

/** The time the run starts, in words; for a repeat also the next three runs. */
function whenSentence(when: WhenValue, createdAt: string | undefined): React.ReactNode {
  if (when.when === 'once')
    return (
      <>
        {' '}
        <b>{onceWords(when)}</b>
      </>
    )
  if (when.when === 'repeat') {
    const next = upcomingRuns(when, createdAt).map(runLabel).join(', ')
    return (
      <>
        {' '}
        <b>{describeRepeat(when.rule, runTime(when))}</b>
        {next === '' ? '' : `. Next: ${next}`}
      </>
    )
  }
  return null
}

function BranchEdit({ view, actions }: Pick<Launcher, 'view' | 'actions'>): React.JSX.Element {
  return (
    <>
      <Button size="sm" variant="ghost" icon={Pencil} onClick={actions.toggleBranchEdit}>
        Edit
      </Button>
      {view.editingBranch && (
        <BranchInput initial={view.shownBranch ?? ''} onChange={actions.setBranchName} />
      )}
    </>
  )
}

/** Holds what is typed, so the field can be empty while Start falls back to the suggested name. */
function BranchInput(props: {
  initial: string
  onChange: (name: string) => void
}): React.JSX.Element {
  const [draft, setDraft] = useState(props.initial)
  return (
    <input
      autoFocus
      onFocus={(e) => e.target.select()}
      className="start-work__branch-input"
      aria-label="Branch name"
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value)
        props.onChange(e.target.value)
      }}
    />
  )
}

/** Where the work happens: a new branch and worktree, the workspace folder, or a chosen branch. */
function wherePart(view: LauncherView, actions: Launcher['actions']): React.ReactNode {
  if (view.global) return <> in your home folder. It shows in Scratch</>
  return (
    <>
      {' '}
      in <b>{view.repo?.name}</b>
      {view.isPrompt ? <PromptBranch {...{ view, actions }} /> : <ChosenBranch view={view} />}
    </>
  )
}

function PromptBranch({ view, actions }: Pick<Launcher, 'view' | 'actions'>): React.JSX.Element {
  const base = <Mono>{view.git.base ?? ''}</Mono>
  if (view.shownBranch === null) return <>, in the workspace folder on its current branch {base}</>
  return (
    <>
      {' '}
      on a new branch <Mono>{view.shownBranch}</Mono> <BranchEdit {...{ view, actions }} />, in a
      new worktree from {base}
      {view.naming && <span className="start-work__naming">. The agent is still naming it</span>}
    </>
  )
}

function ChosenBranch({ view }: { view: LauncherView }): React.JSX.Element {
  const { selected } = view
  if (selected?.kind === 'ticket') {
    const branch = branchOf(selected.issue)
    return (
      <>
        {' '}
        on <Mono>{branch}</Mono>, in <Mono>{worktreeFolder(branch)}</Mono>
      </>
    )
  }
  return (
    <>
      {' '}
      on the existing branch <Mono>{selected?.kind === 'branch' ? selected.name : ''}</Mono>
    </>
  )
}

function startSentence(view: LauncherView, actions: Launcher['actions']): React.ReactNode {
  const { selected, when } = view
  const option = view.runAsOptions.find((o) => o.value === view.runAs)
  const who = view.runAs === 'agent' ? view.agentName : (option?.label ?? view.runAs)
  const ticket =
    selected?.kind === 'ticket' ? (
      <>
        {' '}
        <b>{selected.issue.key}</b>
      </>
    ) : null
  return (
    <>
      <b>{who}</b> starts{ticket}
      {wherePart(view, actions)}
      {whenSentence(when, view.editing?.createdAt)}
      {'.'}
    </>
  )
}

/** The one sentence above the button: what Start will do, or what to do first. */
function Sentence({ view, actions }: Pick<Launcher, 'view' | 'actions'>): React.ReactNode {
  if (view.mode === 'scratch')
    return 'A terminal opens in your home folder. It belongs to no workspace, so it shows under Scratch in the sidebar.'
  if (view.mode === 'terminal')
    return (
      <>
        A terminal opens in the <b>{view.repo?.name}</b> folder, on its current branch{' '}
        <Mono>{view.git.base ?? ''}</Mono>. No agent starts.
      </>
    )
  if (!view.hasTarget)
    return view.promptOnly
      ? 'Type what the agent should do. Save stays off until you do.'
      : 'Type what the agent should do, or pick a ticket or branch. Start stays off until you do.'
  return startSentence(view, actions)
}

function buttonLabel(view: LauncherView): string {
  if (view.editing !== null) return 'Save changes'
  if (view.mode === 'scratch' || view.mode === 'terminal') return 'Open terminal'
  if (view.when.when === 'once') return `Schedule for ${onceWords(view.when).split(' at ')[0]}`
  if (view.when.when === 'repeat')
    return `Schedule ${describeRepeat(view.when.rule, runTime(view.when))}`
  return 'Start'
}

function warning(view: LauncherView): string | null {
  if (view.when.when === 'now' || !view.hasTarget) return null
  return view.when.when === 'once'
    ? "Terminator must be open then. If it's closed, the run waits in Needs you."
    : 'Terminator must be open then. A missed run waits in Needs you.'
}

/** What is wrong right now, as a person reads it: a failed start, or a choice that cannot run. */
const problemOf = (view: LauncherView): string | null => view.error ?? repeatRefusal(view)

export function LauncherReceipt({
  view,
  actions,
}: Pick<Launcher, 'view' | 'actions'>): React.JSX.Element {
  const blocked = scheduleProblem(view) !== null || (view.mode === 'start' && !view.hasTarget)
  const message = problemOf(view)
  const warn = warning(view)
  return (
    <div className="start-work__go">
      <p className="start-work__receipt" data-testid="start-work-receipt">
        <Sentence {...{ view, actions }} />
        {warn !== null && <span className="start-work__warning">{warn}</span>}
        {message !== null && (
          <span role="alert" className="start-work__error">
            {message}
          </span>
        )}
      </p>
      {view.editing !== null && (
        <Button onClick={actions.cancel}>
          Cancel <Kbd>Esc</Kbd>
        </Button>
      )}
      <Button variant="primary" disabled={blocked} onClick={() => void actions.start()}>
        {buttonLabel(view)}
        <Kbd>↵</Kbd>
      </Button>
    </div>
  )
}
