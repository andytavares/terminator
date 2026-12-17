import React from 'react'
import { Plus } from 'lucide-react'
import { Kbd, ModalShell } from '@terminator/extension-ui'
import { AcrossRepos } from './AcrossRepos'
import { LauncherList, OrOpen } from './LauncherList'
import { LauncherReceipt } from './LauncherReceipt'
import { LauncherSetup, ReachChip } from './LauncherSetup'
import { runLabel } from './WhenChoices'
import { nextRunOf } from './scheduled-runs'
import { cycleRunAs } from './start-work'
import { useLauncher, type Launcher } from './use-launcher'
import type { Schedule } from '../../../../core-shared/src/schemas/schedules.schema'
import './StartWork.css'

const FIELD_LABEL = 'Tell an agent what to do, or search your tickets and branches'

/** Tab, Enter and the arrow keys belong to the field; on any other control they do what it does. */
const fromField = (target: EventTarget): boolean => target instanceof HTMLTextAreaElement

function keyMoves(e: React.KeyboardEvent, { view, actions, selectedIndex }: Launcher) {
  // A field of several lines keeps the arrow keys for moving the caret between them.
  const choosing = view.mode === 'start' && !view.promptOnly && !view.query.includes('\n')
  const arrows: Record<string, () => void> = choosing
    ? {
        ArrowDown: () => actions.select(Math.min(selectedIndex + 1, view.rows.length - 1)),
        ArrowUp: () => actions.select(Math.max(selectedIndex - 1, 0)),
      }
    : {}
  return {
    ...arrows,
    Tab: () => actions.setRunAs(cycleRunAs(view.runAsOptions, view.runAs, e.shiftKey ? -1 : 1)),
    Enter: () => void actions.start(),
  } as Record<string, () => void>
}

/** The key's action: ⌘R anywhere, the field's own keys only from the field. */
function keyAction(e: React.KeyboardEvent, launcher: Launcher): (() => void) | undefined {
  const { mode } = launcher.view
  if (e.key.toLowerCase() === 'r' && (e.metaKey || e.ctrlKey))
    return mode === 'scratch' ? undefined : () => launcher.actions.togglePanel('workspace')
  if (!fromField(e.target) || (e.key === 'Enter' && e.shiftKey)) return undefined
  return keyMoves(e, launcher)[e.key]
}

function handleKey(e: React.KeyboardEvent, launcher: Launcher): void {
  // The several-workspaces mode has its own Enter.
  if (launcher.view.mode === 'across') return
  const run = keyAction(e, launcher)
  if (run === undefined) return
  e.preventDefault()
  run()
}

/** The launcher: type a prompt or search, choose how it runs, press Enter. */
export function StartWork({ onClose }: { onClose: () => void }): React.JSX.Element {
  const launcher = useLauncher(onClose)
  const { view, actions } = launcher
  const field = <Field {...launcher} />
  return (
    <ModalShell label="Start work" placement="top" onDismiss={actions.dismiss}>
      <div className="start-work" onKeyDown={(e) => handleKey(e, launcher)}>
        {view.editing !== null && <EditHead editing={view.editing} />}
        {view.mode === 'across' ? (
          <AcrossRepos prompt={view.query} onClose={onClose} field={<AcrossTop {...launcher} />} />
        ) : (
          <>
            {field}
            {!view.promptOnly && <LauncherList {...launcher} />}
            {!view.promptOnly && (
              <OrOpen
                mode={view.mode}
                workspaceName={view.repo?.name ?? null}
                onMode={actions.setMode}
              />
            )}
            <LauncherSetup {...{ view, actions }} />
            <LauncherReceipt {...{ view, actions }} />
          </>
        )}
      </div>
    </ModalShell>
  )
}

/** The several-workspaces form's top: the same field, and the Reach chip to go back. */
function AcrossTop(launcher: Launcher): React.JSX.Element {
  return (
    <>
      <Field {...launcher} />
      <div className="start-work__setup">
        <ReachChip {...launcher} />
      </div>
    </>
  )
}

/** The one always-present field: a prompt to start, or a search of tickets and branches. */
function Field({ view, actions }: Launcher): React.JSX.Element {
  return (
    <div className="start-work__input">
      <Plus aria-hidden="true" />
      <textarea
        autoFocus
        rows={1}
        value={view.query}
        placeholder={FIELD_LABEL}
        aria-label={FIELD_LABEL}
        onChange={(e) => actions.typeQuery(e.target.value)}
      />
      <Kbd>Esc</Kbd>
    </div>
  )
}

/** Edit mode's top: its title, then when the run was made and whether it has run. */
function EditHead({ editing }: { editing: Schedule }): React.JSX.Element {
  const nextRun = nextRunOf(editing, new Date())
  const history =
    editing.lastRunAt === null
      ? "It hasn't run yet."
      : `Last run ${runLabel(new Date(editing.lastRunAt))}${nextRun === null ? '' : `, next ${runLabel(nextRun)}`}.`
  return (
    <div className="start-work__head">
      <h2 className="start-work__title">Edit scheduled run</h2>
      <p className="start-work__created">
        Created {runLabel(new Date(editing.createdAt))}. {history}
      </p>
    </div>
  )
}
