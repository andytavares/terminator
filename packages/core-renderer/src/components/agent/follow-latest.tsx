import React, { useState } from 'react'
import { ArrowDown } from 'lucide-react'
import { Button } from '@terminator/extension-ui'

// A few pixels of slack: a fractional scroll position never lands exactly on the end.
const END_SLACK_PX = 24

// The log lays out in column-reverse, so the browser keeps it at the latest as content arrives,
// and its scroll position is 0 at the latest and negative above it.
const isAtLatest = (log: HTMLElement): boolean => -log.scrollTop <= END_SLACK_PX

/** Whether the log shows its latest content, and a way back to it. */
export function useAtLatest(log: React.RefObject<HTMLDivElement | null>) {
  const [atLatest, setAtLatest] = useState(true)
  const onScroll = (): void => {
    if (log.current) setAtLatest(isAtLatest(log.current))
  }
  return { atLatest, onScroll, jumpToLatest: (): void => log.current?.scrollTo({ top: 0 }) }
}

export function JumpToLatest({ onJump }: { onJump: () => void }): React.JSX.Element {
  return (
    <Button size="sm" icon={ArrowDown} className="agent-view__jump" onClick={onJump}>
      Jump to latest
    </Button>
  )
}
