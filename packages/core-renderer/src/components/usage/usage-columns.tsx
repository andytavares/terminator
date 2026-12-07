import React from 'react'
import { ShareBar, Sparkline, type DataTableColumn } from '@terminator/extension-ui'
import type { UsageState } from '../../../../core-shared/src/usage/usage-state'
import {
  STATE_ORDER,
  VIA,
  formatActive,
  stateLabel,
  viaShares,
  type Period,
  type StatedRow,
} from './usage-model'

export function StateText({
  state,
  period,
}: {
  state: UsageState
  period: Period
}): React.JSX.Element {
  return <span className="usage__state">{stateLabel(state, period)}</span>
}

function Reached({ row }: { row: StatedRow['row'] }): React.JSX.Element {
  const shares = viaShares(row.byVia)
  if (shares.length > 0) return <ShareBar label={`How ${row.label} was reached`} shares={shares} />
  return <span className="usage__dim">{row.byVia.shown ? VIA.shown.label : '—'}</span>
}

function identityColumns(period: Period): DataTableColumn<StatedRow>[] {
  return [
    {
      id: 'feature',
      header: 'Feature',
      sortValue: ({ row }) => row.label,
      render: ({ row }) => (
        <span className="usage__name" title={row.id}>
          {row.label}
        </span>
      ),
    },
    {
      id: 'state',
      header: 'State',
      sortValue: ({ state }) => STATE_ORDER.indexOf(state),
      render: ({ state }) => <StateText state={state} period={period} />,
    },
    {
      id: 'uses',
      header: 'Uses',
      align: 'end',
      sortValue: ({ row }) => row.usesInPeriod,
      render: ({ row }) => row.usesInPeriod.toLocaleString(),
    },
  ]
}

function dailyColumn(period: Period): DataTableColumn<StatedRow> {
  return {
    id: 'daily',
    header: period === 'all' ? 'Daily, 30 days' : `Daily, ${period} days`,
    render: ({ row }) => (
      <span className="usage__spark">
        <Sparkline values={row.daily} size="sm" />
      </span>
    ),
  }
}

function measureColumns(period: Period): DataTableColumn<StatedRow>[] {
  return [
    dailyColumn(period),
    { id: 'via', header: 'How it was reached', render: ({ row }) => <Reached row={row} /> },
    {
      id: 'active',
      header: 'Active time',
      align: 'end',
      sortValue: ({ row }) => row.activeMs,
      render: ({ row }) => formatActive(row.activeMs),
    },
  ]
}

export function featureColumns(period: Period): DataTableColumn<StatedRow>[] {
  return [...identityColumns(period), ...measureColumns(period)]
}
