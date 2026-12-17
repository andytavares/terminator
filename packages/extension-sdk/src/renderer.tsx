import { useEffect, useRef, useState, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'

/** Calls one of this extension's own channels. The handler owns the result shape, so the caller
 * states it. A call without a payload sends `{}`, which is also what the remote bridge sends in
 * its place. */
export function invoke<T = unknown>(channel: string, payload: unknown = {}): Promise<T> {
  return window.electronAPI.extensionBridge.invoke(channel, payload) as Promise<T>
}

/** Renders an extension view into the `#app` element of its `index.html`. */
export function mountExtension(view: ReactElement): void {
  const element = document.getElementById('app')
  if (!element) throw new Error('No #app element')
  createRoot(element).render(view)
}

/** Opens an address in the person's browser: a view cannot open a window of its own. Settles
 * when the open has, whether or not it succeeded. */
export function openInBrowser(url: string): Promise<void> {
  return window.electronAPI.shell.openExternal(url).then(
    () => {},
    () => {}
  )
}

/** The view's `usage` member (types/renderer.d.ts). Named here, not imported: importing that
 * file declares its window type, which would replace the core's where both are compiled. */
interface UsageWindow {
  electronAPI: { usage?: { record?(feature: string, outcome?: { failed?: boolean }): void } }
}

/** Counts one use of `feature`, an id from this extension's `contributes.usage`; the core adds the
 * extension id. Since 6.1.0. */
export function recordUsage(feature: string, outcome?: { failed?: boolean }): void {
  const { usage } = (window as unknown as UsageWindow).electronAPI
  // shortcut: a view in a window of its own runs on the app's preload, which has no `record`, so
  // its uses are not counted (opening the window is); add the call there if those uses matter.
  if (!usage?.record) return
  if (outcome) usage.record(feature, outcome)
  else usage.record(feature)
}

export interface TopBarTab {
  id: string
  label: string
  /** A number after the label, such as the inbox's unprocessed items. */
  count?: number
  /** What a screen reader says when the label and count are not enough: "Forge, 2 need you". */
  accessibleName?: string
}

export interface TopBarTabsDeclaration {
  /** Names the group for assistive technology: "Vault sections". */
  label: string
  tabs: TopBarTab[]
  /** The id of the tab on screen. */
  current: string
  onSelect: (tab: string) => void
}

// The frame messages of packages/core-shared/src/frame-wire.ts, which this package cannot import.
const FRAME_TABS_MESSAGE = 'terminator:frame-tabs'
const TABS_SHOWN_MESSAGE = 'terminator:tabs-shown'
const SELECT_TAB_MESSAGE = 'terminator:select-tab'

function postToApp(message: unknown): void {
  // A packaged app's frame page is file://, which has no referrer: '*' is the only target there.
  const origin = document.referrer ? new URL(document.referrer).origin : '*'
  window.parent.postMessage(message, origin)
}

/** Listens for the app's answers: its tabs are shown, or the operator picked one. */
function useAppAnswers(onSelect: (tab: string) => void, onShown: () => void): void {
  const handlers = useRef({ onSelect, onShown })
  useEffect(() => {
    handlers.current = { onSelect, onShown }
  })
  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      if (event.source !== window.parent) return
      const data = event.data as { type?: string; tab?: unknown } | null
      if (data?.type === TABS_SHOWN_MESSAGE) handlers.current.onShown()
      if (data?.type === SELECT_TAB_MESSAGE && typeof data.tab === 'string') {
        handlers.current.onSelect(data.tab)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])
}

/** Puts the view's sections in the app's top bar. True once the app shows them, so the view drops
 * its own row; a view in a window of its own keeps it. Since 6.4.0. */
export function useTopBarTabs({ label, tabs, current, onSelect }: TopBarTabsDeclaration): boolean {
  const framed = window.parent !== window
  const [shown, setShown] = useState(false)
  useAppAnswers(onSelect, () => setShown(true))
  const declaration = JSON.stringify({ label, tabs, current })
  useEffect(() => {
    if (!framed) return
    postToApp({ type: FRAME_TABS_MESSAGE, ...JSON.parse(declaration) })
  }, [framed, declaration])
  useEffect(() => {
    if (!framed) return
    return () => postToApp({ type: FRAME_TABS_MESSAGE, label: '', tabs: [], current: '' })
  }, [framed])
  return shown
}
