import React from 'react'
import { Check, Circle, LoaderCircle, type LucideIcon } from 'lucide-react'
import { Markdown } from '@terminator/extension-ui'
import { plural } from '@terminator/extension-sdk/plain'
import { useSessionStore } from '../../stores/session.store'
import { useWorkspaceStore } from '../../stores/workspace.store'
import type { Project } from '../../../../core-shared/src/types/index'
import { openLinkExternally } from '../home/thread-actions'
import { changesOf, relativeTo, type Transcript, type Usage } from './fold-updates'
import './ContextRail.css'

/** "+3 −2"; nothing removed shows no removed count. */
export function LineCounts({ added, removed }: { added: number; removed: number }) {
  return (
    <>
      <span className="agent-changes__added">{`+${added}`}</span>
      {removed > 0 && <span className="agent-changes__removed">{`−${removed}`}</span>}
    </>
  )
}

/** The project of the tab, if it has one. */
function useTabProject(sessionId: string): Project | undefined {
  const projectId = useSessionStore((s) => s.sessions.get(sessionId)?.projectId ?? null)
  return useWorkspaceStore((s) =>
    [...s.projectsByWorkspaceId.values()].flat().find((p) => p.id === projectId)
  )
}

/** The name of the workspace of the tab's project; null when the project is in none. */
export function useWorkspaceName(sessionId: string): string | null {
  const project = useTabProject(sessionId)
  return useWorkspaceStore(
    (s) => s.workspaces.find((w) => w.id === project?.workspaceId)?.name ?? null
  )
}

function WorksIn({ sessionId }: { sessionId: string }) {
  const workspace = useWorkspaceName(sessionId)
  const branch = useTabProject(sessionId)?.gitBranch
  if (workspace === null) return null
  return (
    <section role="group" aria-label="Works in" className="agent-rail__section">
      <h3 className="agent-rail__head">Works in</h3>
      <p className="agent-rail__where">
        <span>{workspace}</span>
        {branch && <code className="agent-rail__branch">{branch}</code>}
      </p>
    </section>
  )
}

function ChangedInChat({ transcript, cwd }: { transcript: Transcript; cwd: string }) {
  const changes = changesOf(transcript.entries)
  if (changes.length === 0) return null
  return (
    <section className="agent-rail__section">
      <h3 className="agent-rail__head">
        Changed in this chat
        <span className="agent-rail__count">{`${changes.length} ${plural(changes.length, 'file')}`}</span>
      </h3>
      <ul className="agent-rail__files" aria-label="Changed in this chat">
        {changes.map((file) => (
          <li key={file.path}>
            <span className="agent-rail__path">{relativeTo(cwd, file.path)}</span>
            <LineCounts added={file.added} removed={file.removed} />
          </li>
        ))}
      </ul>
    </section>
  )
}

const contextPercent = ({ used, size }: Usage): number =>
  size > 0 ? Math.round((used / size) * 100) : 0

/** Context used as a percentage, and the cost when the agent reports one. */
function contextLabel(usage: Usage): string {
  const { cost } = usage
  const spent = cost
    ? ` · ${cost.currency === 'USD' ? '$' : `${cost.currency} `}${cost.amount.toFixed(2)}`
    : ''
  return `${contextPercent(usage)}% used${spent}`
}

function ContextUsed({ usage }: { usage: Usage }) {
  const width = `${Math.min(contextPercent(usage), 100)}%`
  return (
    <section className="agent-rail__section">
      <h3 className="agent-rail__head">
        Context
        <span className="agent-rail__count">{contextLabel(usage)}</span>
      </h3>
      <span className="agent-rail__meter" aria-hidden>
        <span className="agent-rail__meter-fill" style={{ width }} />
      </span>
    </section>
  )
}

const PLAN_ICON: Record<string, LucideIcon> = { completed: Check, in_progress: LoaderCircle }

/** The agent's plan as a checklist, headed by how much of it is done. */
function PlanList({ plan }: { plan: NonNullable<Transcript['plan']> }) {
  const done = plan.filter((item) => item.status === 'completed').length
  return (
    <section className="agent-rail__section agent-plan">
      <h3 className="agent-rail__head">
        Plan
        <span className="agent-rail__count">{`${done} of ${plan.length} done`}</span>
      </h3>
      <ul className="agent-plan__items" aria-label="Plan">
        {plan.map((item, i) => {
          const Icon = PLAN_ICON[item.status] ?? Circle
          return (
            <li key={i} className={`agent-plan__item agent-plan__item--${item.status}`}>
              <Icon
                aria-hidden="true"
                className={item.status === 'in_progress' ? 'tmui-spin' : undefined}
              />
              <Markdown inline fetchesNothing onOpenLink={openLinkExternally}>
                {item.content}
              </Markdown>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

interface ContextRailProps {
  sessionId: string
  transcript: Transcript
  cwd: string
  /** The plan shows while the agent runs a turn only. */
  running: boolean
}

/** Beside the transcript: where the chat works, its plan, the files it changed and the context
 *  it used. AgentView.css hides it when the view is too narrow to hold it beside the column. */
export function ContextRail({ sessionId, transcript, cwd, running }: ContextRailProps) {
  // A new chat opens on its greeting, with nothing to say beside it yet.
  if (transcript.entries.length === 0) return null
  return (
    <aside className="agent-rail" aria-label="About this chat">
      <WorksIn sessionId={sessionId} />
      {running && transcript.plan && <PlanList plan={transcript.plan} />}
      <ChangedInChat transcript={transcript} cwd={cwd} />
      {transcript.usage && <ContextUsed usage={transcript.usage} />}
    </aside>
  )
}
