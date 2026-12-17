import React, { useEffect, useRef, useState } from 'react'
import { FolderPlus, Plus } from 'lucide-react'
import { AskSheet, Button } from '@terminator/extension-ui'
import { CreateWorkspaceDialog } from '../sidebar/CreateWorkspaceDialog'
import { useStartWorkStore } from './start-work'
import { useWorkspaceStore } from '../../stores/workspace.store'
import { recordUse } from '../../usage/record'
import './FirstRun.css'

/** True once the workspaces have loaded and there are none: Home has nothing to show yet. */
function useIsFirstRun(): boolean {
  return useWorkspaceStore((s) => s.workspacesLoaded && s.workspaces.length === 0)
}

/** First run shows only with no workspace and nothing else on Home: a scratch terminal or a run
 * with no workspace still shows. */
export function useShowsFirstRun(desk: {
  asks: readonly unknown[]
  allThreads: readonly unknown[]
}): boolean {
  return useIsFirstRun() && desk.asks.length === 0 && desk.allThreads.length === 0
}

/** Records one use when the first task appears on a Home that showed first run. */
export function useFirstTaskUse(firstRun: boolean, taskCount: number): void {
  const sawFirstRun = useRef(false)
  useEffect(() => {
    if (firstRun) sawFirstRun.current = true
    else if (sawFirstRun.current && taskCount > 0) {
      sawFirstRun.current = false
      recordUse('core.home.first-run.first-task', 'app', {
        declare: { label: 'First task after first run', kind: 'control', source: 'core' },
      })
    }
  }, [firstRun, taskCount])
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

function openLauncherFromFirstRun(): void {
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
        <Button icon={Plus} shortcut="⌘N" onClick={openLauncherFromFirstRun}>
          Start work
        </Button>
      </Step>
      <Step
        number={3}
        title="Answer here"
        detail="When an agent asks, the question turns amber. Press 1 to 9 to answer."
      >
        <span className="first-run__later">After step 2</span>
      </Step>
    </ol>
  )
}

/** A greyed example of an ask, so the first one is no surprise. It answers nothing. */
function ExampleAsk(): React.JSX.Element {
  return (
    <div className="first-run__example" aria-hidden="true" inert>
      <p className="first-run__example-label">What an ask looks like · example</p>
      <AskSheet
        question="Do you want to create BoardScreen.tsx?"
        task="Your task"
        where="your-repo / your-branch"
        waiting="waiting just now"
        choices={[
          { number: 1, label: 'Yes' },
          { number: 2, label: 'Yes, and allow edits this session' },
          { number: 3, label: 'No' },
        ]}
        onChoose={() => undefined}
      />
    </div>
  )
}

/** What Home shows before there is a workspace: the three steps to a first answer. */
export function FirstRun(): React.JSX.Element {
  const [addingWorkspace, setAddingWorkspace] = useState(false)
  return (
    <section className="first-run" aria-label="Get started">
      <p className="first-run__welcome">Welcome to Terminator</p>
      <h1 className="first-run__title">Give your agents something to do.</h1>
      <p className="first-run__lead">
        Home shows what your agents are doing, and stops you only when one needs you.
      </p>
      <Steps onAddWorkspace={() => setAddingWorkspace(true)} />
      <ExampleAsk />
      <p className="first-run__note">
        Insights and Scheduled fill in once your agents have done some work.
      </p>
      {addingWorkspace && <CreateWorkspaceDialog onClose={() => setAddingWorkspace(false)} />}
    </section>
  )
}
