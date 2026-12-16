import React, { useState } from 'react'
import { FolderPlus, Plus } from 'lucide-react'
import { Button } from '@terminator/extension-ui'
import { CreateWorkspaceDialog } from '../sidebar/CreateWorkspaceDialog'
import { useStartWorkStore } from './start-work'
import { useWorkspaceStore } from '../../stores/workspace.store'
import { recordUse } from '../../usage/record'
import './FirstRun.css'

/** True once the workspaces have loaded and there are none: Home has nothing to show yet. */
export function useIsFirstRun(): boolean {
  return useWorkspaceStore((s) => s.workspacesLoaded && s.workspaces.length === 0)
}

interface StepProps {
  number: number
  title: string
  detail: string
  current?: boolean
  children: React.ReactNode
}

function Step({ number, title, detail, current, children }: StepProps): React.JSX.Element {
  return (
    <li className="first-run__step" aria-current={current ? 'step' : undefined}>
      <em className="first-run__number" aria-hidden="true">
        {number}
      </em>
      <div className="first-run__text">
        <b>{title}</b>
        <span>{detail}</span>
      </div>
      {children}
    </li>
  )
}

function startWork(): void {
  recordUse('core.home.first-run.start-work', 'click', {
    declare: { label: 'Start work from first run', kind: 'control', source: 'core' },
  })
  useStartWorkStore.getState().openLauncher()
}

function Steps({ onAddWorkspace }: { onAddWorkspace: () => void }): React.JSX.Element {
  return (
    <ol className="first-run__steps">
      <Step
        number={1}
        title="Add a workspace"
        detail="A folder with your code. Agents work on its branches."
        current
      >
        <Button variant="primary" icon={FolderPlus} onClick={onAddWorkspace}>
          Add workspace
        </Button>
      </Step>
      <Step number={2} title="Start work" detail="Pick workspaces and an agent, or type a prompt.">
        <Button icon={Plus} shortcut="⌘N" onClick={startWork}>
          Start work
        </Button>
      </Step>
      <Step
        number={3}
        title="Answer here"
        detail="When an agent asks a question, it shows at the top of Home. Press 1 to 9 to answer."
      >
        <span className="first-run__later">After step 2</span>
      </Step>
    </ol>
  )
}

/** What Home shows before there is a workspace: the three steps to a first answer. */
export function FirstRun(): React.JSX.Element {
  const [addingWorkspace, setAddingWorkspace] = useState(false)
  return (
    <section className="first-run" aria-label="Get started">
      <h2 className="first-run__lead">
        Home shows what your agents are doing, and stops you only when one needs you.
      </h2>
      <Steps onAddWorkspace={() => setAddingWorkspace(true)} />
      <p className="first-run__note">
        Insights and Scheduled fill in once your agents have done some work.
      </p>
      {addingWorkspace && <CreateWorkspaceDialog onClose={() => setAddingWorkspace(false)} />}
    </section>
  )
}
