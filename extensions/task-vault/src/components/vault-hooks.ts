import type React from 'react'
import { useEffect, useRef } from 'react'
import { recordUsage } from '@terminator/extension-sdk/renderer'

/** Runs `reload` whenever the vault index changes; resubscribes when `deps` change. */
export function useIndexReload(reload: () => void, deps: unknown[]): void {
  useEffect(() => {
    return window.electronAPI.extensionBridge.on('task-vault:push:index-updated', () => reload())
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
}

/** Counts one use of the feature `id` each time the component mounts. */
export function useRecordUsageOnMount(id: string): void {
  useEffect(() => {
    recordUsage(id)
  }, [id])
}

/** True when a key press belongs to a text field, so a single-letter vault key must not act on it. */
function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.closest('input, textarea, select, [contenteditable="true"]') !== null
}

/** True for a bare key: no Command, Control or Alt held. */
function isBareKey(e: KeyboardEvent | React.KeyboardEvent): boolean {
  return !e.metaKey && !e.ctrlKey && !e.altKey
}

/** Runs the handler bound to the pressed key, unless focus is in a text field or a modifier is held. */
export function runVaultKey(
  e: KeyboardEvent | React.KeyboardEvent,
  handlers: Record<string, (() => void) | undefined>
): void {
  if (!isBareKey(e) || isTextEntry(e.target)) return
  const handler = handlers[e.key.length === 1 ? e.key.toLowerCase() : e.key]
  if (!handler) return
  e.preventDefault()
  handler()
}

/** Binds single-letter keys on the vault's document while the component is mounted. */
export function useVaultKeys(handlers: Record<string, (() => void) | undefined>): void {
  const latest = useRef(handlers)
  useEffect(() => {
    latest.current = handlers
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      runVaultKey(e, latest.current)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
}
