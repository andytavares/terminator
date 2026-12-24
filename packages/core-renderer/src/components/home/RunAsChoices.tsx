import React from 'react'
import { Kbd, SegmentedControl } from '@terminator/extension-ui'
import { recordUse } from '../../usage/record'
import type { RunAs, RunAsOption } from './start-work'

interface RunAsChoicesProps {
  options: RunAsOption[]
  runAs: RunAs
  onPick: (value: RunAs) => void
  /** Shows ⌘1…⌘9 on the first nine, for a launcher where those keys pick the type. */
  numbered?: boolean
}

/** The Session type radio group: one compact option per type, with its ⌘ digit where the launcher binds them. */
export function RunAsChoices({
  options,
  runAs,
  onPick,
  numbered = false,
}: RunAsChoicesProps): React.JSX.Element {
  return (
    <SegmentedControl
      label="Session type"
      className="start-work__options"
      value={runAs}
      onChange={(value) => {
        recordPick(options, value)
        onPick(value)
      }}
      options={options.map((option, index) => ({
        value: option.value,
        accessibleName: option.label,
        label: <OptionLabel option={option} shortcut={numbered && index < 9 ? index + 1 : null} />,
      }))}
    />
  )
}

function recordPick(options: RunAsOption[], value: RunAs): void {
  const option = options.find((candidate) => candidate.value === value)
  recordUse(`core.start-work.option.${value}`, 'click', {
    declare: { label: `Run as ${option?.label ?? value}`, kind: 'control', source: 'core' },
  })
}

function OptionLabel({
  option,
  shortcut,
}: {
  option: RunAsOption
  /** The ⌘ digit that picks it, when the launcher binds one. */
  shortcut: number | null
}): React.JSX.Element {
  return (
    <>
      <span className="start-work__radio" aria-hidden="true" />
      <span title={option.description}>{option.label}</span>
      {shortcut !== null && <Kbd>{`⌘${shortcut}`}</Kbd>}
    </>
  )
}
