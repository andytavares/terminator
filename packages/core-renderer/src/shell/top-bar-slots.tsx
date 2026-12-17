import React, { createContext, useContext, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'

type SlotName = 'tabs' | 'actions'

interface TopBarSlots {
  elements: Record<SlotName, HTMLElement | null>
  /** The callback refs the top bar puts on its slot elements. */
  refs: Record<SlotName, (element: HTMLElement | null) => void>
}

const TopBarSlotsContext = createContext<TopBarSlots | null>(null)

/** Holds the top bar's slots, so a page anywhere under it can fill them. */
export function TopBarSlotsProvider({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const [tabs, setTabs] = useState<HTMLElement | null>(null)
  const [actions, setActions] = useState<HTMLElement | null>(null)
  const slots = useMemo(
    () => ({ elements: { tabs, actions }, refs: { tabs: setTabs, actions: setActions } }),
    [tabs, actions]
  )
  return <TopBarSlotsContext.Provider value={slots}>{children}</TopBarSlotsContext.Provider>
}

/** The top bar's slot refs, for the bar itself. */
export function useTopBarSlotRefs(): TopBarSlots['refs'] | null {
  return useContext(TopBarSlotsContext)?.refs ?? null
}

function TopBarSlot({ name, children }: { name: SlotName; children: React.ReactNode }) {
  const element = useContext(TopBarSlotsContext)?.elements[name]
  return element ? createPortal(children, element) : null
}

/** A page's own tabs, drawn in the top bar after its title: Home's Today, Insights, Scheduled. */
export function TopBarTabs({ children }: { children: React.ReactNode }): React.JSX.Element | null {
  return <TopBarSlot name="tabs">{children}</TopBarSlot>
}

/** A page's actions, drawn at the top bar's right end: New chat, Start work. */
export function TopBarActions({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element | null {
  return <TopBarSlot name="actions">{children}</TopBarSlot>
}
