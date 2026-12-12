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

/** A message's text nodes, each with where its text starts in the message's joined text. */
interface RenderedText {
  text: string
  nodes: { node: Text; start: number }[]
}

function renderedTextOf(message: Element): RenderedText {
  const walker = document.createTreeWalker(message, NodeFilter.SHOW_TEXT, outsideButtons)
  const joined: RenderedText = { text: '', nodes: [] }
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    joined.nodes.push({ node: node as Text, start: joined.text.length })
    joined.text += (node as Text).data
  }
  return joined
}

/** The text node and offset of `at`; `end` takes the node a match ends in, not the next one. */
function pointAt({ nodes }: RenderedText, at: number, end: boolean): [Text, number] {
  const holder = nodes.filter(({ start }) => (end ? start < at : start <= at)).pop() ?? nodes[0]
  return [holder.node, at - holder.start]
}

// Whitespace in the query matches any whitespace, so a quote copied across paragraphs is found.
const patternOf = (query: string): RegExp =>
  new RegExp(
    query
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\s+/g, '\\s*'),
    'gi'
  )

/** Each case-insensitive match of the query in the messages' rendered text, in document order.
 *  A match may cross formatting, like `**al**pha`, but never runs from one message into the next. */
function matchRanges(log: HTMLElement, query: string): Range[] {
  if (query.trim() === '') return []
  const ranges: Range[] = []
  for (const message of log.querySelectorAll('.agent-message')) {
    const joined = renderedTextOf(message)
    for (const match of joined.text.matchAll(patternOf(query))) {
      const range = document.createRange()
      range.setStart(...pointAt(joined, match.index, false))
      range.setEnd(...pointAt(joined, match.index + match[0].length, true))
      ranges.push(range)
    }
  }
  return ranges
}

// A runtime without the CSS Custom Highlight API still counts and scrolls, unmarked.
const canHighlight = (): boolean => typeof CSS !== 'undefined' && 'highlights' in CSS

/** Adds `ranges` to the named highlight. Every agent view on screen shares it, so each one takes
 *  back only its own ranges. */
function addRanges(name: string, ranges: Range[]): () => void {
  const highlight = CSS.highlights.get(name) ?? new Highlight()
  CSS.highlights.set(name, highlight)
  for (const range of ranges) highlight.add(range)
  return () => {
    for (const range of ranges) highlight.delete(range)
    if (highlight.size === 0) CSS.highlights.delete(name)
  }
}

function markMatches(ranges: Range[], current: Range | undefined): () => void {
  if (!canHighlight() || ranges.length === 0) return () => undefined
  const others = addRanges(
    'agent-find',
    ranges.filter((range) => range !== current)
  )
  const own = addRanges('agent-find-current', current ? [current] : [])
  return () => {
    others()
    own()
  }
}

/** The current match's index once a redraw may have dropped matches under it. */
const withinCount = (current: number, total: number): number =>
  Math.max(0, Math.min(current, total - 1))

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
    return markMatches(ranges, ranges[withinCount(current, ranges.length)])
  }, [log, query, current, onCount, redraws])
  useLayoutEffect(() => {
    const ranges = log.current && query ? matchRanges(log.current, query) : []
    const range = ranges[withinCount(current, ranges.length)]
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
  const position = controls.total === 0 ? 0 : withinCount(find.current, controls.total) + 1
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
