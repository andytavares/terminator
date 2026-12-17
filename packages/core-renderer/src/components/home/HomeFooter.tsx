import React from 'react'
import { useWorkThreads } from './useWorkThreads'
import { isKeptAside } from '../../home/settle'
import { ArchivedTasks } from './ArchivedTasks'
import { SettledTasks } from './SettledTasks'

/** The settled and archived tasks; nothing while both are empty. */
export function HomeFooter(): React.JSX.Element | null {
  const { threads, settledThreads } = useWorkThreads()
  if (settledThreads.length === 0 && !threads.some(isKeptAside)) return null
  return (
    <footer className="home-foot">
      <span className="home-foot__spacer" />
      <SettledTasks />
      <ArchivedTasks />
    </footer>
  )
}
