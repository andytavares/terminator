import React, { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { AskDock, type AskDockAnswer } from '@terminator/extension-ui'
import { useExtensionRegistry } from '../extensions/registry'
import { useSettingsPanel } from '../stores/settings-panel.store'
import { useDeskSelection } from '../components/home/desk-selection'
import { useHomeView } from '../components/home/home-view'
import { useDeskModel } from '../components/home/useDeskModel'
import { openAsk, runAskAction } from '../components/home/desk-actions'
import { SnoozeMenu } from '../components/home/SnoozeMenu'
import { useDismissalsStore } from '../home/dismissals'
import { askSignature, settleSignature } from '../home/desk-order'
import { askingLaneOf, threadOfAsk } from '../home/ask-threads'
import type { DeskAsk } from '../home/core-asks'
import type { WorkThread } from '../home/work-threads'
import './AskDockHost.css'

const HOME_TAB_ID = 'core.home'
const CHOICE_ACTION = /^choice-(\d+)$/
const ANSWER_KEY = /^[1-9]$/

/** Focuses the dock when it shows an ask with answer keys; ⌘⇧A asks it first. */
const useDockFocus = create<{ focus: (() => boolean) | null }>(() => ({ focus: null }))

/** Puts focus on the dock and says true, or says false when no dock offers answer keys. */
export function focusAskDock(): boolean {
  return useDockFocus.getState().focus?.() ?? false
}

/** The oldest open ask, at the foot of the stage, or of Settings while Settings hides the stage.
 * Home's Today shows its own asks, so the dock stays away while Today shows. */
export function AskDockHost({ overSettings = false }: { overSettings?: boolean }) {
  const settingsOpen = useSettingsPanel((s) => s.section !== null)
  const onHome = useExtensionRegistry((s) => s.activeGlobalTabId === HOME_TAB_ID)
  const homeShowsToday = useHomeShowsToday()
  if (settingsOpen !== overSettings) return null
  if (!overSettings && onHome && homeShowsToday) return null
  return <OldestAsk />
}

/** Home shows Today, with its asks, unless a task page or another view replaces it. */
function useHomeShowsToday(): boolean {
  const taskOpen = useDeskSelection((s) => s.openThreadKey !== null)
  const view = useHomeView((s) => s.view)
  return !taskOpen && view === 'desk'
}

const bySince = (a: DeskAsk, b: DeskAsk): number => Date.parse(a.since) - Date.parse(b.since)

function OldestAsk(): React.JSX.Element | null {
  const { asks, threads, now } = useDeskModel()
  const open = useMemo(() => asks.filter((ask) => ask.kind === 'answer').sort(bySince), [asks])
  if (open.length === 0) return null
  return <ShownAsk ask={open[0]} moreCount={open.length - 1} threads={threads} now={now} />
}

interface ShownAskProps {
  ask: DeskAsk
  moreCount: number
  threads: readonly WorkThread[]
  now: number
}

function ShownAsk({ ask, moreCount, threads, now }: ShownAskProps): React.JSX.Element {
  const [snoozing, setSnoozing] = useState(false)
  const dock = useRef<HTMLElement>(null)
  const answers = useMemo(() => answersOf(ask), [ask])
  const answer = useMemo(() => (number: number) => answerAsk(ask, number), [ask])
  useDockFocusWhile(answers.length > 0, dock)
  useAnswerKeys(answers, answer)
  const snooze = (until: number): void => {
    setSnoozing(false)
    useDismissalsStore.getState().snooze(ask.id, until, askSignature(ask))
  }
  return (
    <div className="ask-dock-host">
      <AskDock
        ref={dock}
        question={questionOf(ask)}
        from={fromOf(ask, threads)}
        answers={answers}
        moreCount={moreCount}
        onAnswer={answer}
        onOpen={() => void openAsk(ask)}
        onSnooze={() => setSnoozing(true)}
      />
      {snoozing && <SnoozeMenu now={now} onPick={snooze} onClose={() => setSnoozing(false)} />}
    </div>
  )
}

/** The ask's numbered choices, as the keys that answer them. */
export function answersOf(ask: DeskAsk): AskDockAnswer[] {
  return ask.actions.flatMap((action) => {
    const choice = CHOICE_ACTION.exec(action.id)
    if (!choice) return []
    const number = Number(choice[1])
    return [{ number, label: action.label, ...descriptionOf(ask, number) }]
  })
}

/** What the agent said a choice means, when its question hook named it. */
function descriptionOf(ask: DeskAsk, number: number): { description?: string } {
  const description = ask.choices?.find((choice) => choice.number === number)?.description
  return description ? { description } : {}
}

/** Answers as Home's row does: the choice runs, and an answer that ends the ask marks it done. */
export function answerAsk(ask: DeskAsk, number: number): void {
  const actionId = `choice-${number}`
  void runAskAction(ask, actionId)
  if (ask.actions.some((action) => action.id === actionId && action.dismiss)) {
    useDismissalsStore.getState().settle(ask.id, settleSignature(ask))
  }
}

/** Core's own asks have a stock title ("Needs you"); the question is in the detail. */
export function questionOf(ask: DeskAsk): string {
  return ask.source === 'core' ? ask.detail || ask.title : ask.title
}

/** "task · repo/branch" from the work the ask is about, else where the ask says it is. */
function fromOf(ask: DeskAsk, threads: readonly WorkThread[]): string {
  const thread = threadOfAsk(ask, threads)
  const lane = thread ? askingLaneOf(thread, ask) : undefined
  if (thread && lane) return `${thread.title} · ${lane.repoName}/${lane.branch}`
  return ask.where ?? ''
}

function useDockFocusWhile(answerable: boolean, dock: React.RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!answerable) return
    useDockFocus.setState({
      focus: () => {
        dock.current?.focus()
        return dock.current !== null
      },
    })
    return () => useDockFocus.setState({ focus: null })
  }, [answerable, dock])
}

// A dialog or a menu owns its keys, as a field or a terminal owns typing. The design system's
// modals are native <dialog> elements, which carry no role attribute.
const OWNS_KEYS =
  'input, textarea, select, [contenteditable], .xterm, dialog, [role="dialog"], [role="menu"]'

function ownsKeys(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(OWNS_KEYS) !== null
}

/** 1 to 9 answer the shown ask from anywhere but a field, a terminal, a dialog or a menu. */
function useAnswerKeys(answers: readonly AskDockAnswer[], answer: (number: number) => void): void {
  useEffect(() => {
    if (answers.length === 0) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      if (!ANSWER_KEY.test(event.key) || ownsKeys(event.target)) return
      if (!answers.some((choice) => choice.number === Number(event.key))) return
      event.preventDefault()
      answer(Number(event.key))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [answers, answer])
}
