import React from 'react'
import {
  AppWindow,
  Box,
  Check,
  CircleAlert,
  CircleCheck,
  Copy,
  ExternalLink,
  FolderOpen,
  Globe,
  SquareTerminal,
  type LucideIcon,
} from 'lucide-react'
import { Button, CodeBlock } from '@terminator/extension-ui'
import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'
import { openTerminal } from '../../mcp/renderer-tools'
import { openLinkExternally } from '../home/thread-actions'
import { useHandoffsStore } from '../../stores/handoffs.store'
import { placeWords, type Step } from './handoff-session'
import { copyCommand } from './handoff-actions'

const PLACE_ICONS: Record<Step['where']['kind'], LucideIcon | null> = {
  browser: Globe,
  'mac-terminal': SquareTerminal,
  environment: Box,
  app: AppWindow,
  other: null,
}

/** "github.com/acme/api/pull/491": the address without its scheme, for a button label. */
function shortAddress(url: string): string {
  try {
    const { host, pathname } = new URL(url)
    return `${host}${pathname.replace(/\/$/, '')}`
  } catch {
    return url
  }
}

function PlaceButton({ where }: { where: Step['where'] }): React.JSX.Element | null {
  const { kind, url, folder } = where
  if (kind === 'browser' && url !== undefined) {
    return (
      <Button size="sm" icon={ExternalLink} onClick={() => openLinkExternally(url)}>
        Open {shortAddress(url)}
      </Button>
    )
  }
  if (kind === 'mac-terminal' && folder !== undefined) {
    return (
      <Button size="sm" icon={FolderOpen} onClick={() => void openTerminal({ cwd: folder })}>
        Open terminal here
      </Button>
    )
  }
  return null
}

function StepPlace({ where }: { where: Step['where'] }): React.JSX.Element {
  const Icon = PLACE_ICONS[where.kind]
  return (
    <div className="handoff-step__place">
      {Icon && <Icon aria-hidden="true" className="handoff-step__place-icon" />}
      <span className="handoff-step__place-words">{placeWords(where)}</span>
      <PlaceButton where={where} />
    </div>
  )
}

function StepCommand({ command, shortcut }: { command: string; shortcut?: string }) {
  return (
    <div className="handoff-step__command">
      <CodeBlock code={command} language="bash" />
      <Button size="sm" icon={Copy} shortcut={shortcut} onClick={() => copyCommand(command)}>
        Copy
      </Button>
    </div>
  )
}

function StepChecks({ step }: { step: Step }): React.JSX.Element {
  return (
    <div className="handoff-step__checks">
      <div className="handoff-step__check handoff-step__check--expect">
        <b>
          <CircleCheck aria-hidden="true" />
          You should see
        </b>
        <span>{step.expect}</span>
      </div>
      <div className="handoff-step__check handoff-step__check--if-not">
        <b>
          <CircleAlert aria-hidden="true" />
          If not
        </b>
        <span>{step.ifNot}</span>
      </div>
    </div>
  )
}

/** The step's number on the rail, as the checkbox that ticks it. */
function StepTick({
  handoff,
  index,
  ticked,
}: {
  handoff: Handoff
  index: number
  ticked: boolean
}) {
  const toggle = (): void => void useHandoffsStore.getState().tick(handoff.id, index, !ticked)
  return (
    <label className="handoff-step__tick">
      <input
        type="checkbox"
        aria-label={`Step ${index + 1} done`}
        checked={ticked}
        onChange={toggle}
      />
      <span aria-hidden="true">{ticked ? <Check /> : index + 1}</span>
    </label>
  )
}

export interface HandoffStepProps {
  handoff: Handoff
  index: number
  /** The step whose command C copies shows the key on its Copy button. */
  copiesWithKey: boolean
}

/** One step on the numbered rail: what to do, where, the command, and what to check. */
export function HandoffStep({ handoff, index, copiesWithKey }: HandoffStepProps) {
  const step = handoff.steps[index]
  const ticked = handoff.ticked.includes(index)
  return (
    <li className={ticked ? 'handoff-step handoff-step--ticked' : 'handoff-step'}>
      <StepTick handoff={handoff} index={index} ticked={ticked} />
      <div className="handoff-step__body">
        <span className="handoff-step__action">{step.action}</span>
        <StepPlace where={step.where} />
        {step.command !== undefined && (
          <StepCommand command={step.command} shortcut={copiesWithKey ? 'C' : undefined} />
        )}
        <StepChecks step={step} />
      </div>
      <span className="handoff-step__count">{`${index + 1} of ${handoff.steps.length}`}</span>
    </li>
  )
}
