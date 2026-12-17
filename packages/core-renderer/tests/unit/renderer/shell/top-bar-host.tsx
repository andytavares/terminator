import React from 'react'
import { TopBarSlotsProvider, useTopBarSlotRefs } from '../../../../src/shell/top-bar-slots'

/** The two slots ShellTopBar hosts, named so a test can look inside each. */
function TopBarSlotHosts(): React.JSX.Element {
  const refs = useTopBarSlotRefs()
  return (
    <>
      <div ref={refs?.tabs} role="group" aria-label="Top bar tabs" />
      <div ref={refs?.actions} role="group" aria-label="Top bar actions" />
    </>
  )
}

/** A render wrapper with the top bar's slots, so TopBarTabs and TopBarActions have a place. */
export function TopBarHost({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <TopBarSlotsProvider>
      <TopBarSlotHosts />
      {children}
    </TopBarSlotsProvider>
  )
}
