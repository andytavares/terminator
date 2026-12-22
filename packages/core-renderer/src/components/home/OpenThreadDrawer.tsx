import React, { Suspense, lazy } from 'react'
import { useDeskSelection } from './desk-selection'
import { HomeSkeleton } from './HomeSkeleton'

const ThreadDrawer = lazy(() => import('./ThreadDrawer').then((m) => ({ default: m.ThreadDrawer })))

/** The drawer of the thread that is open; its code loads the first time one opens. */
export function OpenThreadDrawer(): React.JSX.Element | null {
  const openThreadKey = useDeskSelection((s) => s.openThreadKey)
  if (openThreadKey === null) return null
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <ThreadDrawer />
    </Suspense>
  )
}
