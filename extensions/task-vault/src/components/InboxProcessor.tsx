import React, { useState } from 'react'
import type { IndexedTask } from '../vault/types'
import { FileToPicker } from './FileToPicker'
import { useVaultStore } from '../stores/vault.store'
import { Button, Kbd } from '@terminator/extension-ui'
import { recordUsage } from '@terminator/extension-sdk/renderer'
import { Check, Clock, Trash2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useVaultKeys } from './vault-hooks'

type InboxStep = 'actionable' | 'two-minute' | 'destination'

interface InboxProcessorProps {
  items: IndexedTask[]
  onDone: () => void
  /** Back to the list without finishing; without it, Back to list finishes. */
  onBack?: () => void
}

/** Where an item goes: an action, and for filing, a destination or a new project. */
export interface Decision {
  action: string
  dest?: string
  newProjectName?: string
}

/** Whether processing failed for a reason other than the item already being gone. */
function failed(result: unknown): boolean {
  if (!result || typeof result !== 'object' || !('error' in result)) return false
  return (result as { error: string }).error !== 'STALE_ID'
}

function recordInboxProcess(rejected: boolean): void {
  recordUsage('inbox-process', rejected ? { failed: true } : undefined)
}

function submitDecision(item: IndexedTask, decision: Decision): Promise<unknown> {
  return window.electronAPI.extensionBridge.invoke('task-vault:vault:process-inbox-item', {
    taskId: item.id,
    action: decision.action,
    destination: decision.dest,
    newProjectName: decision.newProjectName,
  })
}

/** Steps through the items one decision at a time; returns the current item and `decide`. */
function useInboxQueue(props: InboxProcessorProps) {
  const { items, onDone } = props
  // The list it was opened with: the inbox reloads as each item is filed, and
  // walking the shrinking list by index would skip the item after each one.
  const [queue] = useState(items)
  const [currentIdx, setCurrentIdx] = useState(0)
  const [step, setStep] = useState<InboxStep>('actionable')
  const [isProcessing, setIsProcessing] = useState(false)
  const { refreshInboxCount } = useVaultStore()
  const current = queue[currentIdx]

  function advanceToNext() {
    setIsProcessing(false)
    setStep('actionable')
    if (currentIdx + 1 >= queue.length) onDone()
    else setCurrentIdx(currentIdx + 1)
  }

  async function decideItem(decision: Decision) {
    if (!current || isProcessing) return
    setIsProcessing(true)
    try {
      const rejected = failed(await submitDecision(current, decision))
      recordInboxProcess(rejected)
      if (rejected) return setIsProcessing(false)
      await refreshInboxCount()
      advanceToNext()
    } catch {
      recordInboxProcess(true)
      setIsProcessing(false)
    }
  }

  return { current, currentIdx, total: queue.length, step, setStep, decide: decideItem }
}

/** Files to a new area (created first, in the path form resolveSource expects) or a new project. */
export async function fileToNew(
  decide: (d: Decision) => Promise<void>,
  kind: 'project' | 'area',
  name: string
) {
  if (kind === 'project') return decide({ action: 'file', newProjectName: name })
  await window.electronAPI.extensionBridge
    .invoke('task-vault:vault:create-area', { name })
    .catch(() => {})
  await decide({ action: 'file', dest: `areas/${name}.md` })
}

interface StepProps {
  item: IndexedTask
  setStep: (step: InboxStep) => void
  decide: (decision: Decision) => Promise<void>
}

interface ClarifyOption {
  icon: LucideIcon
  title: string
  detail: string
  shortcut: string
  tone?: 'primary' | 'danger'
  run: () => void
}

function ClarifyOptionButton({ option }: { option: ClarifyOption }): React.JSX.Element {
  const { icon: Icon, tone } = option
  return (
    <button
      className={`inbox-processor__option${tone ? ` inbox-processor__option--${tone}` : ''}`}
      onClick={option.run}
    >
      <Icon className="tm-icon" aria-hidden="true" />
      <span className="inbox-processor__option-text">
        <b>{option.title}</b>
        <small>{option.detail}</small>
      </span>
      <Kbd>{option.shortcut}</Kbd>
    </button>
  )
}

/** The three answers to "Is this something to do?", in key order Y, S, T. */
function clarifyOptions({
  setStep,
  decide,
}: Pick<StepProps, 'setStep' | 'decide'>): ClarifyOption[] {
  return [
    {
      icon: Check,
      title: 'Yes, it’s a task',
      detail: 'Next you pick Today, a project or someday',
      shortcut: 'Y',
      tone: 'primary',
      run: () => setStep('two-minute'),
    },
    {
      icon: Clock,
      title: 'Someday',
      detail: 'Keep it in the backlog for later',
      shortcut: 'S',
      run: () => void decide({ action: 'someday' }),
    },
    {
      icon: Trash2,
      title: 'Trash it',
      detail: 'Remove it from the inbox',
      shortcut: 'T',
      tone: 'danger',
      run: () => void decide({ action: 'trash' }),
    },
  ]
}

function ActionableStep({ setStep, decide }: StepProps): React.JSX.Element {
  const options = clarifyOptions({ setStep, decide })
  useVaultKeys({ y: options[0].run, s: options[1].run, t: options[2].run })
  return (
    <div className="inbox-processor__step">
      <p className="inbox-processor__question">Is this something to do?</p>
      <div className="inbox-processor__options">
        {options.map((option) => (
          <ClarifyOptionButton key={option.shortcut} option={option} />
        ))}
      </div>
    </div>
  )
}

function TwoMinuteStep({ setStep, decide }: StepProps): React.JSX.Element {
  return (
    <div className="inbox-processor__step">
      <p className="inbox-processor__question">Can it be done in &lt;2 minutes?</p>
      <div className="inbox-processor__actions">
        <Button variant="primary" onClick={() => void decide({ action: 'do-now' })}>
          Do now — Today
        </Button>
        <Button onClick={() => setStep('destination')}>No — File it</Button>
      </div>
    </div>
  )
}

function DestinationStep({ item, setStep, decide }: StepProps): React.JSX.Element {
  return (
    <div className="inbox-processor__step">
      <p className="inbox-processor__question">Where does it belong?</p>
      <FileToPicker
        prefilledQuery={item.project ?? item.area ?? ''}
        onSelect={(filePath) => void decide({ action: 'file', dest: filePath })}
        onSelectNew={(kind, name) => void fileToNew(decide, kind, name)}
        onClose={() => setStep('two-minute')}
      />
      <div className="inbox-processor__actions" style={{ marginTop: 10 }}>
        <Button onClick={() => void decide({ action: 'someday' })}>Backlog</Button>
        <Button onClick={() => setStep('two-minute')}>Back</Button>
      </div>
    </div>
  )
}

const STEPS: Record<InboxStep, (props: StepProps) => React.JSX.Element> = {
  actionable: ActionableStep,
  'two-minute': TwoMinuteStep,
  destination: DestinationStep,
}

function ItemCard({ item }: { item: IndexedTask }): React.JSX.Element {
  return (
    <div className="inbox-processor__item">
      <h2 className="inbox-processor__text">{item.text}</h2>
      {item.project && <span className="daily-log__meta">{`@${item.project}`}</span>}
      {item.area && <span className="daily-log__meta">{`#${item.area}`}</span>}
    </div>
  )
}

function ClarifyProgress(props: { at: number; total: number; onBack: () => void }) {
  useVaultKeys({ Escape: props.onBack })
  return (
    <div className="inbox-processor__progress">
      <span>
        Clarifying {props.at} of {props.total}
      </span>
      <div
        className="inbox-processor__bar"
        role="progressbar"
        aria-label="Clarify progress"
        aria-valuemin={1}
        aria-valuemax={props.total}
        aria-valuenow={props.at}
      >
        <i style={{ width: `${(props.at / props.total) * 100}%` }} />
      </div>
      <Button variant="ghost" size="sm" onClick={props.onBack}>
        Back to list
        <Kbd>Esc</Kbd>
      </Button>
    </div>
  )
}

export function InboxProcessor(props: InboxProcessorProps): React.JSX.Element {
  const { current, currentIdx, total, step, setStep, decide } = useInboxQueue(props)
  if (!current) {
    return <div className="inbox-processor__empty">All items processed!</div>
  }
  const Step = STEPS[step]
  return (
    <div className="inbox-processor">
      <ClarifyProgress at={currentIdx + 1} total={total} onBack={props.onBack ?? props.onDone} />
      <ItemCard item={current} />
      <Step item={current} setStep={setStep} decide={decide} />
    </div>
  )
}
