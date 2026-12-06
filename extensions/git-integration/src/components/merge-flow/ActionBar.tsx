import React from 'react'
import { Button } from '@terminator/extension-ui'
import { choose } from '../text'

interface Props {
  isRebase: boolean
  pendingResolution: { text: string; strategy: string } | null
  onKeepMine: () => void
  onKeepTheirs: () => void
  onKeepBoth: () => void
  onEdit: () => void
  onConfirm: () => void
}

/** Keep yours or keep incoming: pressed while it is the pending choice. In a rebase, ours is
 *  the branch being rebased onto, so it is the incoming side. */
function KeepSideButton(props: { side: 'ours' | 'theirs'; bar: Props; onClick: () => void }) {
  const key = choose(props.side === 'ours', 'M', 'T')
  const yours = (props.side === 'ours') !== props.bar.isRebase
  const [label, lane] = choose(yours, ['Keep yours', 'you'], ['Keep incoming', 'people'])
  const pressed = props.bar.pendingResolution?.strategy === props.side
  return (
    <Button
      size="sm"
      variant={pressed ? 'primary' : 'secondary'}
      aria-pressed={pressed}
      onClick={props.onClick}
      title={`${label} [${key}]`}
    >
      <span className={`action-bar__indicator action-bar__indicator--${lane}`} aria-hidden="true" />
      {label} <kbd className="tmui-kbd">{key}</kbd>
    </Button>
  )
}

export function ActionBar(props: Props) {
  const { pendingResolution } = props
  return (
    <div className="action-bar">
      <div className="action-bar__left">
        <KeepSideButton side="ours" bar={props} onClick={props.onKeepMine} />
        <KeepSideButton side="theirs" bar={props} onClick={props.onKeepTheirs} />
        <Button size="sm" onClick={props.onKeepBoth} title="Keep both [B]">
          Keep both <kbd className="tmui-kbd">B</kbd>
        </Button>
        <Button size="sm" onClick={props.onEdit} title="Edit by hand [E]">
          Edit by hand <kbd className="tmui-kbd">E</kbd>
        </Button>
      </div>
      <div className="action-bar__right">
        {pendingResolution && (
          <Button size="sm" variant="primary" onClick={props.onConfirm} title="Confirm [Enter]">
            Confirm <kbd className="tmui-kbd">↵</kbd>
          </Button>
        )}
      </div>
    </div>
  )
}
