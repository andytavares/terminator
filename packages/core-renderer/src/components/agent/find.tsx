import React, { useEffect, useLayoutEffect, useState } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { IconButton } from '@terminator/extension-ui'
import { recordUse } from '../../usage/record'
import type { TranscriptEntry } from './fold-updates'
import { splitAttachedContext } from './attached-context'

export interface FindState {
  query: string
  current: number
}

export const noFind: FindState = { query: '', current: 0 }

type MessageEntry = Extract<TranscriptEntry, { kind: 'message' }>

/** The text a message shows: a sent message without the context that went after it. */
export const shownText = (entry: MessageEntry): string =>
  entry.role === 'user' ? splitAttachedContext(entry.text).text : entry.text

const outsideButtons: NodeFilter = (node) =>
  node.parentElement?.closest('button') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT

function rangesIn(node: Text, needle: string): Range[] {
  const ranges: Range[] = []
  const haystack = node.data.toLowerCase()
  for (
    let at = haystack.indexOf(needle);
    at !== -1;
    at = haystack.indexOf(needle, at + needle.length)
  ) {
    const range = document.createRange()
    range.setStart(node, at)
    range.setEnd(node, at + needle.length)
    ranges.push(range)
  }
  return ranges
}

/** Each case-insensitive match of the query in the messages' rendered text, in document order.
 *  A match never spans text nodes, so text split by formatting (`**al**pha`) is not found. */
function matchRanges(log: HTMLElement, query: string): Range[] {
  const needle = query.toLowerCase()
  const ranges: Range[] = []
  for (const message of log.querySelectorAll('.agent-message')) {
    const walker = document.createTreeWalker(message, NodeFilter.SHOW_TEXT, outsideButtons)
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      ranges.push(...rangesIn(node as Text, needle))
  }
  return ranges
}

// A runtime without the CSS Custom Highlight API still counts and scrolls, unmarked.
const canHighlight = (): boolean => typeof CSS !== 'undefined' && 'highlights' in CSS

function markMatches(ranges: Range[], current: Range | undefined): () => void {
  if (!canHighlight() || ranges.length === 0) return () => undefined
  CSS.highlights.set('agent-find', new Highlight(...ranges.filter((range) => range !== current)))
  if (current) CSS.highlights.set('agent-find-current', new Highlight(current))
  return () => {
    CSS.highlights.delete('agent-find')
    CSS.highlights.delete('agent-find-current')
  }
}

export interface FindMarking {
  find: FindState
  onCount: (total: number) => void
}

/** Counts each change to the log's DOM while `watching`: a streamed chunk, a code block's late
 *  colours or a source toggle replaces text nodes, and a range on a removed node marks nothing. */
function useLogRedraws(log: React.RefObject<HTMLElement | null>, watching: boolean): number {
  const [redraws, setRedraws] = useState(0)
  useEffect(() => {
    if (!watching || !log.current) return
    const observer = new MutationObserver(() => setRedraws((count) => count + 1))
    observer.observe(log.current, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  }, [log, watching])
  return redraws
}

/** Marks the query's matches in the log and reports how many there are, again after each redraw.
 *  Only a new query or a move scrolls, so a streaming reply doesn't pull the view back. */
export function useFindMarks(
  log: React.RefObject<HTMLElement | null>,
  { find, onCount }: FindMarking
): void {
  const { query, current } = find
  const redraws = useLogRedraws(log, query !== '')
  useLayoutEffect(() => {
    const ranges = log.current && query ? matchRanges(log.current, query) : []
    onCount(ranges.length)
    return markMatches(ranges, ranges[current])
  }, [log, query, current, onCount, redraws])
  useLayoutEffect(() => {
    const range = log.current && query ? matchRanges(log.current, query)[current] : undefined
    range?.startContainer.parentElement?.scrollIntoView?.({ block: 'center' })
  }, [log, query, current])
}

export interface FindControls {
  find: FindState | null
  total: number
  setTotal: (total: number) => void
  open: () => void
  close: () => void
  setQuery: (query: string) => void
  move: (step: 1 | -1) => void
}

/** The find bar's state: the query, the current match, and how many matches the log shows. */
export function useFind(): FindControls {
  const [find, setFind] = useState<FindState | null>(null)
  const [total, setTotal] = useState(0)
  return {
    find,
    total,
    setTotal,
    open: () => {
      recordUse('core.agent.find', 'shortcut')
      setFind((f) => f ?? noFind)
    },
    close: () => setFind(null),
    setQuery: (query) => setFind({ query, current: 0 }),
    move: (step) =>
      setFind((f) => f && { ...f, current: total === 0 ? 0 : (f.current + step + total) % total }),
  }
}

function onFindKey(e: React.KeyboardEvent, { move, close }: FindControls): void {
  if (e.key === 'Escape') close()
  if (e.key !== 'Enter') return
  e.preventDefault()
  move(e.shiftKey ? -1 : 1)
}

export function FindBar(props: { find: FindState; controls: FindControls }): React.JSX.Element {
  const { find, controls } = props
  const position = controls.total === 0 ? 0 : find.current + 1
  return (
    <div className="agent-find" role="search">
      <input
        autoFocus
        aria-label="Find in the transcript"
        className="agent-find__input"
        value={find.query}
        onChange={(e) => controls.setQuery(e.target.value)}
        onKeyDown={(e) => onFindKey(e, controls)}
      />
      <span className="agent-find__count">{`${position} of ${controls.total}`}</span>
      <IconButton icon={ChevronUp} label="Previous match" onClick={() => controls.move(-1)} />
      <IconButton icon={ChevronDown} label="Next match" onClick={() => controls.move(1)} />
      <IconButton icon={X} label="Close find" onClick={controls.close} />
    </div>
  )
}
