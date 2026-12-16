import React, { type JSX } from 'react'
import { Clock } from 'lucide-react'
import { Button, Checkbox } from '@terminator/extension-ui'
import { useFocusStore } from '../../home/focus-store'
import type { FocusItem } from '../../home/focus'
import type { PlanRow } from '../../home/plan-the-day'
import './PlanTheDay.css'

type Pick = Omit<FocusItem, 'doneByHand'>

export function ColumnTitle({
  icon,
  children,
}: {
  icon: JSX.Element
  children: string
}): JSX.Element {
  return (
    <h3 className="plan__title">
      {icon}
      {children}
    </h3>
  )
}

interface AddProps {
  item: Pick
  disabled: boolean
}

function AddButton({ item, disabled }: AddProps): JSX.Element {
  const pickFocus = useFocusStore((s) => s.pickFocus)
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={disabled}
      aria-label={`Add ${item.title} to today's focus`}
      onClick={() => pickFocus(item)}
    >
      Add
    </Button>
  )
}

export function CarriedOverColumn({ rows, full }: { rows: PlanRow[]; full: boolean }): JSX.Element {
  return (
    <div className="plan__column" role="group" aria-label="Carried over">
      <ColumnTitle icon={<Clock aria-hidden="true" />}>CARRIED OVER</ColumnTitle>
      {rows.length === 0 && <p className="plan__none">Nothing carried over.</p>}
      {rows.map((row) => (
        <div className="plan__row" key={row.id}>
          <Checkbox checked={false} label="Not done" />
          <span>
            {row.title}
            {row.detail && <small>{row.detail}</small>}
          </span>
          <AddButton item={row.item} disabled={full} />
        </div>
      ))}
    </div>
  )
}
