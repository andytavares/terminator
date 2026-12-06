import React, { useState } from 'react'
import { MoreHorizontal, Sparkles } from 'lucide-react'
import { Button, IconButton, Menu, Popover, StateTag } from '@terminator/extension-ui'
import { checkState } from '../../review/review-state'
import { StatusChecksBar, countChecks, summaryStatus } from './StatusChecksBar'
import type { StatusCheck } from '../../schemas/pr-review.schema'
import { DecisionBar } from './DecisionBar'
import './review-layout.css'

export interface ReviewHeaderProps {
  prNumber: number
  title: string
  isDraft: boolean
  checks: StatusCheck[]
  /** Open must-fix findings from the agent; above zero they block at tier 1. */
  mustFixCount: number
  /** Changed lines of a pull request read in chapters; absent on one that fits a page. */
  largeLineCount?: number
  onPause: () => void
  onAskAgent: () => void
  /** Whether the ask form shows under the Ask agent button. */
  askOpen: boolean
  onAskDismiss: () => void
  /** The scope, request and model controls with Run. */
  askForm: React.ReactNode
  onShowOverview?: () => void
  onPopOut?: () => void
  onRefresh: () => void
  refreshing: boolean
  onOpenKeyboardHelp: () => void
  onClose: () => void
}

/** "2 of 8 checks failing", "1 of 8 checks pending", or "Checks pass". */
function checksLabel(checks: StatusCheck[]): string {
  const failCount = checks.filter((c) => c.state === 'fail').length
  const pendingCount = checks.filter((c) => c.state === 'pending').length
  if (failCount > 0) return `${failCount} of ${checks.length} checks failing`
  if (pendingCount > 0) return `${pendingCount} of ${checks.length} checks pending`
  return 'Checks pass'
}

/** A pill that opens a popover under itself. */
function PillPopover(props: { pill: React.ReactNode; label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rh-pill-wrap">
      <button
        aria-expanded={open}
        type="button"
        className="rh-pill"
        onClick={() => setOpen((v) => !v)}
      >
        {props.pill}
      </button>
      {open && (
        <Popover
          label={props.label}
          align="end"
          className="rh-popover"
          onDismiss={() => setOpen(false)}
        >
          {props.children}
        </Popover>
      )}
    </div>
  )
}

function ChecksPill({ checks }: { checks: StatusCheck[] }) {
  const state = checkState(summaryStatus(countChecks(checks)))
  const pill = <StateTag state={state} label={checksLabel(checks)} />
  return (
    <PillPopover pill={pill} label="Status checks">
      <StatusChecksBar checks={checks} defaultExpanded />
    </PillPopover>
  )
}

interface MenuItemProps {
  label: string
  disabled?: boolean
  onSelect: () => void
}

function HeaderMenuItem(props: MenuItemProps & { close: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      className="rh-menu-item"
      disabled={props.disabled}
      onClick={() => {
        props.onSelect()
        props.close()
      }}
    >
      <span>{props.label}</span>
    </button>
  )
}

/** The "more" menu's actions, in order. An action whose handler is absent is left out. */
function menuItems(props: ReviewHeaderProps): MenuItemProps[] {
  const items: (MenuItemProps | false)[] = [
    !!props.onShowOverview && { label: 'Overview', onSelect: props.onShowOverview },
    { label: 'Pause review', onSelect: props.onPause },
    { label: 'Refresh pull request', disabled: props.refreshing, onSelect: props.onRefresh },
    !!props.onPopOut && { label: 'Pop out', onSelect: props.onPopOut },
    { label: 'Keyboard shortcuts', onSelect: props.onOpenKeyboardHelp },
  ]
  return items.filter((item): item is MenuItemProps => item !== false)
}

function MoreMenu({ header }: { header: ReviewHeaderProps }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const closeHeaderMenu = () => setMenuOpen(false)
  return (
    <div className="rh-pill-wrap">
      <IconButton
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        icon={MoreHorizontal}
        label="More review actions"
        onClick={() => setMenuOpen((v) => !v)}
      />
      {menuOpen && (
        <Menu
          label="Review actions"
          align="end"
          className="rh-popover rh-menu"
          onDismiss={closeHeaderMenu}
        >
          {menuItems(header).map((item) => (
            <HeaderMenuItem key={item.label} {...item} close={closeHeaderMenu} />
          ))}
        </Menu>
      )}
    </div>
  )
}

/** "Ask agent" with its form in a popover under it. */
function AskAgentControl(props: ReviewHeaderProps) {
  return (
    <div className="rh-pill-wrap">
      <Button
        aria-label="Ask agent about this PR"
        aria-expanded={props.askOpen}
        variant="ghost"
        icon={Sparkles}
        className="rh-ask-agent"
        onClick={props.onAskAgent}
      >
        <span className="rh-ask-label">Ask agent</span>
      </Button>
      {props.askOpen && (
        <Popover
          label="Ask agent"
          align="end"
          className="rh-popover rh-ask-popover"
          onDismiss={props.onAskDismiss}
        >
          {props.askForm}
        </Popover>
      )}
    </div>
  )
}

function ReviewStates(props: ReviewHeaderProps) {
  return (
    <>
      {props.isDraft && <StateTag state="neutral" label="Draft" />}
      {props.checks.length > 0 && <ChecksPill checks={props.checks} />}
      {props.mustFixCount > 0 && (
        <StateTag state="blocking" label={`${props.mustFixCount} must fix`} />
      )}
      {props.largeLineCount !== undefined && (
        <StateTag state="attention" label={`${props.largeLineCount} lines, read in chapters`} />
      )}
    </>
  )
}

/** The review screen's decision bar: the same bar as the overview, with the review's states. */
export function ReviewHeader(props: ReviewHeaderProps): React.JSX.Element {
  return (
    <DecisionBar
      title={props.title}
      prNumber={props.prNumber}
      states={<ReviewStates {...props} />}
      onBack={props.onShowOverview}
      backLabel="Back to overview"
      actions={
        <>
          <AskAgentControl {...props} />
          <MoreMenu header={props} />
        </>
      }
      onClose={props.onClose}
      closeLabel="Close review"
    />
  )
}
