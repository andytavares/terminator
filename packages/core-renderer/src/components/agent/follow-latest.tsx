import React, { useLayoutEffect, useState } from 'react'
import { ArrowDown } from 'lucide-react'
import { Button } from '@terminator/extension-ui'

// A few pixels of slack: a fractional scrollTop never lands exactly on the end.
const END_SLACK_PX = 24

const isAtEnd = (log: HTMLElement): boolean =>
  log.scrollHeight - log.scrollTop - log.clientHeight <= END_SLACK_PX

function scrollToEnd(log: HTMLElement): void {
  log.scrollTop = log.scrollHeight
}

/** Keeps the log at its end as `content` grows, until the person scrolls away from the end. */
export function useFollowLatest(log: React.RefObject<HTMLDivElement | null>, content: unknown) {
  const [following, setFollowing] = useState(true)
  useLayoutEffect(() => {
    if (following && log.current) scrollToEnd(log.current)
  }, [log, content, following])
  const onScroll = (): void => {
    if (log.current) setFollowing(isAtEnd(log.current))
  }
  const jumpToLatest = (): void => setFollowing(true)
  return { following, onScroll, jumpToLatest }
}

export function JumpToLatest({ onJump }: { onJump: () => void }): React.JSX.Element {
  return (
    <Button size="sm" icon={ArrowDown} className="agent-view__jump" onClick={onJump}>
      Jump to latest
    </Button>
  )
}
