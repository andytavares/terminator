import React, { useEffect, useRef, useState } from 'react'
import { EditorView, keymap } from '@codemirror/view'
import { Annotation, Compartment, EditorState, type Extension } from '@codemirror/state'
import { markdown } from '@codemirror/lang-markdown'
import { GFM } from '@lezer/markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { languages } from '@codemirror/language-data'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { searchKeymap } from '@codemirror/search'
import { livePreviewPlugin } from './livePreview'
import { insertNewlineKeepingHeadingMarker } from './headingEnter'
import { useNotepadSettingsStore } from '../stores/settings.store'
import {
  commentAnchorField,
  commentAnchorDecorations,
  hoveredAnchorField,
  setAnchors,
  setHoveredAnchor,
  type CommentAnchor,
} from './commentField'
import { useLatest } from '../components/useLatest'

// Marks a transaction as adopting a body written by another surface, so the
// update listener does not report it back as a local edit and trigger an
// autosave/broadcast loop.
const externalUpdate = Annotation.define<boolean>()

/** Everything an editor carries that does not depend on its props. */
/** Code and Markdown marks in the theme's syntax tokens, so light and dark both read. */
export const noteHighlightStyle = HighlightStyle.define([
  { tag: [tags.heading1, tags.heading2, tags.heading], color: 'var(--tm-text-primary)' },
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: 'var(--tm-syntax-keyword)' },
  { tag: [tags.function(tags.variableName), tags.className], color: 'var(--tm-syntax-title)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--tm-syntax-number)' },
  { tag: [tags.string, tags.regexp], color: 'var(--tm-syntax-string)' },
  { tag: [tags.comment, tags.meta], color: 'var(--tm-syntax-comment)' },
  { tag: [tags.tagName, tags.typeName], color: 'var(--tm-syntax-tag)' },
  { tag: [tags.attributeName, tags.propertyName], color: 'var(--tm-syntax-attribute)' },
  { tag: [tags.atom, tags.literal], color: 'var(--tm-syntax-literal)' },
  { tag: [tags.link, tags.url], color: 'var(--tm-accent-text)' },
  { tag: [tags.processingInstruction, tags.contentSeparator], color: 'var(--tm-text-faint)' },
  { tag: tags.strong, fontWeight: 'var(--tm-font-weight-strong)' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
])

const BASE_EXTENSIONS: Extension[] = [
  history(),
  markdown({ extensions: [GFM], codeLanguages: languages }),
  syntaxHighlighting(noteHighlightStyle),
  commentAnchorField,
  hoveredAnchorField,
  commentAnchorDecorations,
  EditorView.lineWrapping,
  keymap.of([
    // Ahead of defaultKeymap so Enter at the start of a heading keeps
    // the heading marker with its text.
    { key: 'Enter', run: insertNewlineKeepingHeadingMarker },
    ...defaultKeymap,
    ...historyKeymap,
    ...searchKeymap,
    indentWithTab,
  ]),
]

const EDITOR_THEME = EditorView.theme({
  '&': { height: '100%', fontFamily: 'inherit', caretColor: 'var(--tm-accent-text)' },
  '.cm-content': {
    padding: '16px',
    minHeight: '100%',
    caretColor: 'var(--tm-accent-text)',
  },
  '.cm-focused': { outline: 'none' },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftWidth: '2px',
    borderLeftColor: 'var(--tm-accent-text)',
    marginLeft: '-1px',
  },
  '.notepad-heading': {
    fontWeight: 'var(--tm-font-weight-medium)',
    color: 'var(--tm-text-primary)',
  },
  '.notepad-h1': {
    fontSize: 'var(--tm-font-size-headline)',
    lineHeight: '1.15',
    letterSpacing: '-0.015em',
  },
  '.notepad-h2': { fontSize: 'var(--tm-font-size-xl)', lineHeight: '1.3' },
  '.notepad-h3': { fontSize: 'var(--tm-font-size-lg)' },
  '.notepad-bold': { fontWeight: 'var(--tm-font-weight-strong)' },
  '.notepad-italic': { fontStyle: 'italic' },
  '.notepad-code': {
    fontFamily: 'var(--tm-font-mono)',
    fontSize: '0.875em',
    background: 'var(--tm-overlay-soft)',
    borderRadius: 'var(--tm-radius-xs)',
    padding: '0 4px',
  },
  '.notepad-link': { textDecoration: 'underline', opacity: '0.8' },
  '.notepad-comment-highlight': {
    textDecoration: 'underline 2px var(--tm-accent-text)',
    textUnderlineOffset: '6px',
  },
  '.notepad-comment-highlight--hover': {
    background: 'var(--tm-accent-dim)',
  },
  '.notepad-list-item-line': {
    paddingLeft: '4px',
  },
  '.notepad-strikethrough': {
    textDecoration: 'line-through',
    opacity: '0.6',
  },
  '.notepad-fence-hidden': {
    maxHeight: '0px',
    overflow: 'hidden',
    paddingTop: '0px',
    paddingBottom: '0px',
    fontSize: '0px',
    lineHeight: '0px',
  },
  '.notepad-code-block-line': {
    fontFamily: 'var(--tm-font-mono)',
    fontSize: '13.5px',
    lineHeight: '1.6',
    background: 'var(--tm-overlay-soft)',
    borderLeft: '1px solid var(--tm-overlay)',
    borderRight: '1px solid var(--tm-overlay)',
    padding: '0 14px',
  },
  '.notepad-blockquote-line': {
    borderLeft: '2px solid var(--tm-accent-text)',
    paddingLeft: '12px',
    color: 'var(--tm-text-secondary)',
  },
  '.notepad-hr': {
    border: 'none',
    borderTop: '1px solid var(--tm-overlay)',
    margin: '0',
    display: 'block',
    width: '100%',
  },
  '.notepad-image-widget': {
    maxWidth: '100%',
    maxHeight: '300px',
    display: 'block',
    margin: '4px 0',
  },
  '.notepad-mermaid': {
    display: 'block',
    margin: '8px 0',
    maxWidth: '100%',
    overflow: 'auto',
  },
  '.notepad-mermaid svg': {
    maxWidth: '100%',
    height: 'auto',
  },
})

export interface SelectionAnchor {
  from: number
  to: number
  quote: string
  prefix: string
  suffix: string
  lineTop: number
}

interface NoteEditorProps {
  initialDoc: string
  onChange: (doc: string) => void
  onAnchorsReady?: (getView: () => EditorView | null) => void
  onSelectionChange?: (sel: SelectionAnchor | null) => void
  /** Called with the document offset at the top of the visible area as it changes. */
  onReadingPosChange?: (pos: number) => void
  readOnly?: boolean
  /** When true, show the raw markdown instead of the live-preview rendering. */
  sourceMode?: boolean
}

export function NoteEditor(props: NoteEditorProps): React.JSX.Element {
  const { readOnly, sourceMode } = props
  const containerRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const [compartments] = useState(() => ({
    readOnly: new Compartment(),
    preview: new Compartment(),
  }))
  const onSelectionChangeRef = useLatest(props.onSelectionChange)

  useEffect(() => {
    // React attaches a host element's ref before it runs effects.
    const view = createEditorView(containerRef.current!, props, {
      ...compartments,
      onSelectionChangeRef,
    })
    viewRef.current = view
    props.onAnchorsReady?.(() => viewRef.current)

    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useCompartmentSync(viewRef, compartments.readOnly, readOnlyExtension(readOnly))
  useCompartmentSync(viewRef, compartments.preview, previewExtension(sourceMode))
  const style = useFontSizeStyle()

  const className = sourceMode ? 'notepad-editor-cm notepad-editor-cm--source' : 'notepad-editor-cm'
  return <div ref={containerRef} className={className} data-testid="editor" style={style} />
}

/** The editor's height, and the text size from Notepad's settings, read by notepad.css. */
function useFontSizeStyle(): React.CSSProperties {
  const fontSize = useNotepadSettingsStore((settings) => settings.editorFontSize)
  return { height: '100%', ['--notepad-editor-font-size' as string]: `${fontSize}px` }
}

/** The compartments a mounted editor reconfigures, and the latest selection callback. */
interface EditorWiring {
  readOnly: Compartment
  preview: Compartment
  onSelectionChangeRef: SelectionCallbackRef
}

function createEditorView(parent: HTMLElement, props: NoteEditorProps, wiring: EditorWiring) {
  return new EditorView({
    state: EditorState.create({
      doc: props.initialDoc,
      extensions: [
        ...BASE_EXTENSIONS,
        wiring.preview.of(previewExtension(props.sourceMode)),
        wiring.readOnly.of(readOnlyExtension(props.readOnly)),
        changeListener(props.onChange, wiring.onSelectionChangeRef),
        props.onReadingPosChange ? readingPosReporter(props.onReadingPosChange) : NO_EXTENSIONS,
        EDITOR_THEME,
      ],
    }),
    parent,
  })
}

// Built once, so a compartment's content keeps its identity across renders and
// only a real change reconfigures it.
const READ_ONLY = EditorState.readOnly.of(true)
const EDITABLE = EditorState.readOnly.of(false)
const NO_EXTENSIONS: Extension[] = []

function readOnlyExtension(readOnly: boolean | undefined): Extension {
  return readOnly ? READ_ONLY : EDITABLE
}

/** Raw markdown in source mode, the live-preview rendering otherwise. */
function previewExtension(sourceMode: boolean | undefined): Extension {
  return sourceMode ? NO_EXTENSIONS : livePreviewPlugin
}

/** Reconfigures a compartment whenever its content changes after mount. */
function useCompartmentSync(
  viewRef: React.MutableRefObject<EditorView | null>,
  compartment: Compartment,
  content: Extension
): void {
  useEffect(() => {
    // Effects run in the order they are declared, so NoteEditor's mount effect made the view.
    viewRef.current!.dispatch({ effects: compartment.reconfigure(content) })
  }, [content]) // eslint-disable-line react-hooks/exhaustive-deps
}

type SelectionCallbackRef = React.MutableRefObject<NoteEditorProps['onSelectionChange']>

/** Reports local edits, and the selection (with its quote context) whenever it moves. */
function changeListener(
  onChange: (doc: string) => void,
  onSelectionChangeRef: SelectionCallbackRef
) {
  return EditorView.updateListener.of((update) => {
    const isExternal = update.transactions.some((tr) => tr.annotation(externalUpdate))
    if (update.docChanged && !isExternal) onChange(update.state.doc.toString())

    if (!update.docChanged && !update.selectionSet) return
    const cb = onSelectionChangeRef.current
    if (!cb) return
    cb(selectionAnchorOf(update.view))
  })
}

/**
 * Reports the line at the top of the scroller's visible area. The read goes
 * through `requestMeasure` because it reads layout, which CodeMirror batches
 * into its measure phase rather than forcing a reflow mid-update.
 */
function readingPosReporter(onReadingPosChange: (pos: number) => void): Extension {
  let lastPos = -1
  const measure = (view: EditorView) =>
    view.requestMeasure({
      key: onReadingPosChange,
      read: () => view.scrollDOM.getBoundingClientRect().top - view.documentTop,
      write: (height) => {
        const pos = view.lineBlockAtHeight(height).from
        if (pos === lastPos) return
        lastPos = pos
        onReadingPosChange(pos)
      },
    })
  return [
    EditorView.domEventObservers({ scroll: (_event, view) => measure(view) }),
    EditorView.updateListener.of((update) => {
      if (update.docChanged || update.selectionSet || update.viewportChanged) measure(update.view)
    }),
  ]
}

function selectionAnchorOf(view: EditorView): SelectionAnchor | null {
  const sel = view.state.selection.main
  if (sel.empty) return null
  const doc = view.state.doc.toString()
  const { from, to } = sel
  const coords = view.coordsAtPos(from)
  const containerRect = view.dom.getBoundingClientRect()
  return {
    from,
    to,
    quote: doc.slice(from, to),
    prefix: doc.slice(Math.max(0, from - 32), from),
    suffix: doc.slice(to, Math.min(doc.length, to + 32)),
    lineTop: coords ? coords.top - containerRect.top : 0,
  }
}

/**
 * Replaces the document with a body saved by another surface, keeping the
 * caret where it was (clamped to the new length). No-ops when the text already
 * matches, so an echo of this surface's own save costs nothing.
 */
export function applyExternalDoc(view: EditorView | null, body: string): void {
  if (!view) return
  if (view.state.doc.toString() === body) return
  const anchor = Math.min(view.state.selection.main.head, body.length)
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: body },
    selection: { anchor },
    annotations: externalUpdate.of(true),
  })
}

export function applyAnchors(view: EditorView | null, anchors: CommentAnchor[]): void {
  if (!view) return
  view.dispatch({ effects: [setAnchors.of(anchors)] })
}

export function setEditorHoverAnchor(view: EditorView | null, id: string | null): void {
  if (!view) return
  view.dispatch({ effects: [setHoveredAnchor.of(id)] })
}

export function scrollToAnchor(view: EditorView | null, from: number, to: number): void {
  if (!view) return
  view.dispatch({
    selection: { anchor: from, head: to },
    scrollIntoView: true,
  })
  view.focus()
}

/**
 * Puts the caret at `pos` and lifts it to the top of the viewport, which is how
 * an outline navigates: `scrollToAnchor`'s default "nearest" strategy would
 * leave a heading that is already on screen exactly where it was, so clicking
 * it would look like nothing happened.
 *
 * The position is clamped because the outline is derived from the draft body,
 * which can trail the document by a render when another surface replaces it.
 */
export function scrollToPosition(view: EditorView | null, pos: number): void {
  if (!view) return
  const clamped = Math.min(pos, view.state.doc.length)
  view.dispatch({
    selection: { anchor: clamped },
    effects: EditorView.scrollIntoView(clamped, { y: 'start' }),
  })
  view.focus()
}
