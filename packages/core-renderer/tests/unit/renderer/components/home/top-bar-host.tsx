import React from 'react'
import { render } from '@testing-library/react'
import { TopBarSlotsProvider, useTopBarSlotRefs } from '../../../../../src/shell/top-bar-slots'

/** The app's top bar reduced to its two slots, so a page's tabs and actions have somewhere to go. */
function SlotHost(): React.JSX.Element {
  const refs = useTopBarSlotRefs()
  return (
    <div>
      <div ref={refs?.tabs} />
      <div ref={refs?.actions} />
    </div>
  )
}

/** Renders `page` under a top bar, as the app does. */
export function renderUnderTopBar(page: React.ReactElement): ReturnType<typeof render> {
  return render(
    <TopBarSlotsProvider>
      <SlotHost />
      {page}
    </TopBarSlotsProvider>
  )
}
