import React, { useEffect, useState } from 'react'
import { SegmentedControl, type SegmentedOption } from '@terminator/extension-ui'
import {
  FRAME_TABS_MESSAGE,
  SELECT_TAB_MESSAGE,
  TABS_SHOWN_MESSAGE,
  type FrameTab,
  type FrameTabs,
} from '../../../core-shared/src/frame-wire'
import { TopBarTabs } from '../shell/top-bar-slots'

interface FrameTarget {
  iframeRef: React.RefObject<HTMLIFrameElement | null>
  /** The frame page's origin, so a message to the frame reaches no other page. */
  origin: string
}

function isFrameTabs(data: unknown): data is FrameTabs & { type: string } {
  const message = data as { type?: unknown; tabs?: unknown } | null
  return message?.type === FRAME_TABS_MESSAGE && Array.isArray(message.tabs)
}

/** The tabs the frame's own page last declared; other windows' messages do not count. */
function useDeclaredTabs({ iframeRef, origin }: FrameTarget): FrameTabs | null {
  const [declared, setDeclared] = useState<FrameTabs | null>(null)
  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      const frame = iframeRef.current?.contentWindow
      if (!frame || event.source !== frame || !isFrameTabs(event.data)) return
      const { label, tabs, current } = event.data
      setDeclared(tabs.length > 0 ? { label, tabs, current } : null)
      if (tabs.length > 0) frame.postMessage({ type: TABS_SHOWN_MESSAGE }, origin)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [iframeRef, origin])
  return declared
}

function tabOption({ id, label, count, accessibleName }: FrameTab): SegmentedOption<string> {
  if (!count) return { value: id, label, accessibleName }
  return {
    value: id,
    accessibleName,
    label: (
      <>
        {label} <span className="frame-tab__count">{count}</span>
      </>
    ),
  }
}

/** A frame's own sections, drawn in the app's top bar; picking one tells the frame. */
export function FrameTopBarTabs(target: FrameTarget): React.JSX.Element | null {
  const declared = useDeclaredTabs(target)
  if (!declared) return null
  const select = (tab: string): void => {
    target.iframeRef.current?.contentWindow?.postMessage(
      { type: SELECT_TAB_MESSAGE, tab },
      target.origin
    )
  }
  return (
    <TopBarTabs>
      <SegmentedControl
        label={declared.label}
        options={declared.tabs.map(tabOption)}
        value={declared.current}
        onChange={select}
        size="sm"
      />
    </TopBarTabs>
  )
}
