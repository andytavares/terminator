import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  CornerDownLeft,
  MessagesSquare,
  Paperclip,
  Pencil,
  Quote,
  Send,
  Square,
  X,
} from 'lucide-react'
import { Button, Chip, CommandMenu, IconButton } from '@terminator/extension-ui'
import { useFollowUpQueue } from './use-agent-transcript'
import { recordUse } from '../../usage/record'
import type { AgentCommand, Usage } from './fold-updates'
import { commandHint, useSlashMenu } from './slash-menu'
import { composerMarks } from './composer-marks'
import {
  hasAttachedContext,
  promptWithContext,
  splitAttachedContext,
  type AttachedContext,
  type Citation,
  type SessionContext,
} from './attached-context'
import { SESSION_DRAG_TYPE } from './session-drag'
import {
  attachSessions,
  attachedOf,
  useAttachedContextStore,
} from '../../stores/attached-context.store'
import { useTabDragStore } from '../../terminal/tab-drag'
import { THREAD_DRAG_TYPE, heldThreadOf } from '../home/thread-drag'
import type { WorkThread } from '../../home/work-threads'
import { CitationCommentPopover } from './cite'
import { ChatContextRow } from './ChatContext'
import { useChatContextStore } from '../../stores/chat-context.store'
import { sendFirstMessage } from '../../terminal/chat'
import { readBase64 } from '../../../../core-shared/src/read-base64'
import type { QueuedMessage } from '../../../../core-shared/src/schemas/agents.schema'

type PromptImage = NonNullable<QueuedMessage['images']>[number]

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

interface Attachment {
  name: string
  size: number
  mimeType: string
  /** Base64 without the data URL prefix. */
  data: string
}

/** Why a file cannot go to the agent, in plain words; null when it can. */
function imageProblem(file: File): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return `${file.name} is not a PNG, JPEG, GIF or WebP image.`
  if (file.size > MAX_IMAGE_BYTES) return `${file.name} is larger than 5 MB.`
  return null
}

/** Images of a queued message, back in the composer; the queue kept no names. */
const restored = (queued: PromptImage[], before: number): Attachment[] =>
  queued.map((image, i) => ({
    ...image,
    name: `Image ${before + i + 1}`,
    size: Math.floor((image.data.length * 3) / 4),
  }))

function useAttachments() {
  const [images, setImages] = useState<Attachment[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const add = async (files: File[]): Promise<void> => {
    setProblem(files.map(imageProblem).find((p) => p !== null) ?? null)
    const accepted = files.filter((file) => imageProblem(file) === null)
    if (accepted.length === 0) return
    recordUse('core.agent.attach', 'click')
    const read = await Promise.all(
      accepted.map(async ({ name, size, type }, i) => ({
        name,
        size,
        mimeType: type,
        data: await readBase64(accepted[i]),
      }))
    )
    setImages((current) => [...current, ...read])
  }
  const remove = (index: number): void => setImages((c) => c.filter((_, i) => i !== index))
  const restore = (queued: PromptImage[]): void =>
    setImages((current) => [...current, ...restored(queued, current.length)])
  const sent = (): PromptImage[] => images.map(({ mimeType, data }) => ({ mimeType, data }))
  return { images, problem, add, remove, restore, sent, clear: () => setImages([]) }
}

const withImages = (images: PromptImage[]): { images?: PromptImage[] } =>
  images.length > 0 ? { images } : {}

const imagesOf = (files: FileList | null): File[] =>
  Array.from(files ?? []).filter((file) => file.type.startsWith('image/'))

const isSessionDrag = (e: React.DragEvent): boolean =>
  e.dataTransfer.types.includes(SESSION_DRAG_TYPE)

/** An Inbox card or Home row with no session: it carries only its text. */
const isCardTextDrag = (e: React.DragEvent): boolean =>
  e.dataTransfer.types.includes(THREAD_DRAG_TYPE) && !isSessionDrag(e)

const isContextDrag = (e: React.DragEvent): boolean => isSessionDrag(e) || isCardTextDrag(e)

const CHIP_QUOTE_CHARS = 40

const cutQuote = (quote: string): string =>
  quote.length > CHIP_QUOTE_CHARS ? `${quote.slice(0, CHIP_QUOTE_CHARS)}…` : quote

/** The typed text of a queued message, and how many attached items went with it. */
function queuedLabel(message: QueuedMessage): string {
  const { text, attached } = splitAttachedContext(message.text)
  const count = attached.sessions.length + attached.citations.length + (message.images?.length ?? 0)
  return count === 0 ? text : `${text} · ${count} attached`
}

interface QueueActions {
  onSendNow: (index: number) => void
  onEdit: (index: number) => void
  onRemove: (index: number) => void
}

/** One queued message and what can be done with it before it goes. */
function QueueItem(props: { message: QueuedMessage; index: number; actions: QueueActions }) {
  const { message, index, actions } = props
  const { text } = splitAttachedContext(message.text)
  return (
    <li className="agent-queue__item">
      <span className="agent-queue__text">{queuedLabel(message)}</span>
      <IconButton icon={Send} label={`Send now ${text}`} onClick={() => actions.onSendNow(index)} />
      <IconButton icon={Pencil} label={`Edit ${text}`} onClick={() => actions.onEdit(index)} />
      <IconButton icon={X} label={`Remove ${text}`} onClick={() => actions.onRemove(index)} />
    </li>
  )
}

function QueueList(props: { messages: QueuedMessage[] } & QueueActions): React.JSX.Element | null {
  const { messages } = props
  if (messages.length === 0) return null
  const many = messages.length !== 1
  return (
    <div className="agent-queue">
      <p className="agent-queue__title">
        {`${messages.length} message${many ? 's' : ''} send${many ? '' : 's'} when this turn ends`}
      </p>
      <ul>
        {messages.map((message, i) => (
          <QueueItem key={i} message={message} index={i} actions={props} />
        ))}
      </ul>
    </div>
  )
}

const SOURCE_KIND = { agent: 'agent transcript', terminal: 'terminal output' } as const

const sourceKind = ({ source }: SessionContext): string =>
  source.kind === 'transcript' ? 'session' : SOURCE_KIND[source.origin]

/** A session sent, or to be sent, as context; removable while it waits in the composer. */
export function SessionChip(props: { context: SessionContext; onRemove?: () => void }) {
  const { context, onRemove } = props
  return (
    <li className="agent-context-chip">
      <Chip icon={<MessagesSquare aria-hidden />}>
        {context.title}
        <span className="agent-context-chip__meta">
          {context.branch === null
            ? sourceKind(context)
            : `${sourceKind(context)} · ${context.branch}`}
        </span>
        {onRemove && (
          <IconButton icon={X} size="sm" label={`Remove ${context.title}`} onClick={onRemove} />
        )}
      </Chip>
    </li>
  )
}

type SaveComment = (comment: string, send: boolean) => void

function EditComment(props: { citation: Citation; onSave: SaveComment }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const open = (e: React.MouseEvent<HTMLButtonElement>): void => {
    const { left, bottom } = e.currentTarget.getBoundingClientRect()
    setAt({ x: left, y: bottom })
  }
  const save: SaveComment = (comment, send) => {
    props.onSave(comment, send)
    setAt(null)
  }
  const { quote, comment } = props.citation
  return (
    <>
      <IconButton icon={Pencil} size="sm" label="Edit comment" onClick={open} />
      {at && (
        <CitationCommentPopover
          {...{ quote, comment, at }}
          onSave={save}
          onClose={() => setAt(null)}
        />
      )}
    </>
  )
}

/** A citation; its comment can be edited and the citation removed while it waits in the composer. */
export function CitationChip(props: {
  citation: Citation
  onShowSource: (quote: string) => void
  onEdit?: SaveComment
  onRemove?: () => void
}) {
  const { citation, onEdit, onRemove } = props
  const { quote, comment } = citation
  return (
    <li className="agent-context-chip agent-context-chip--citation">
      <Button variant="ghost" size="sm" icon={Quote} onClick={() => props.onShowSource(quote)}>
        {cutQuote(quote)}
        {comment && <span className="agent-context-chip__meta">{comment}</span>}
      </Button>
      {onEdit && <EditComment citation={citation} onSave={onEdit} />}
      {onRemove && <IconButton icon={X} size="sm" label="Remove citation" onClick={onRemove} />}
    </li>
  )
}

const editCitation =
  (tabId: string, index: number): SaveComment =>
  (comment, send) => {
    const { updateCitation, requestSend } = useAttachedContextStore.getState()
    updateCitation(tabId, index, comment)
    if (send) requestSend(tabId)
  }

function ContextChips(props: { sessionId: string; onShowSource: (quote: string) => void }) {
  const { sessionId } = props
  const attached = useAttachedContextStore(attachedOf(sessionId))
  const { removeSession, removeCitation } = useAttachedContextStore.getState()
  return (
    <>
      {attached.sessions.map((context) => (
        <SessionChip
          key={context.sessionId}
          context={context}
          onRemove={() => removeSession(sessionId, context.sessionId)}
        />
      ))}
      {attached.citations.map((citation, i) => (
        <CitationChip
          key={i}
          citation={citation}
          onShowSource={props.onShowSource}
          onEdit={editCitation(sessionId, i)}
          onRemove={() => removeCitation(sessionId, i)}
        />
      ))}
    </>
  )
}

function Attachments(props: { attachments: AttachmentState; children: React.ReactNode }) {
  const { images, problem, remove } = props.attachments
  return (
    <>
      {problem && (
        <p role="alert" className="agent-composer__problem">
          {problem}
        </p>
      )}
      <ul className="agent-attachments">
        {images.map((image, i) => (
          <li key={i} className="agent-attachment">
            <img
              alt=""
              className="agent-attachment__thumb"
              src={`data:${image.mimeType};base64,${image.data}`}
            />
            <span className="agent-attachment__name">{image.name}</span>
            <span className="agent-attachment__size">{Math.ceil(image.size / 1024)} KB</span>
            <IconButton icon={X} label={`Remove ${image.name}`} onClick={() => remove(i)} />
          </li>
        ))}
        {props.children}
      </ul>
    </>
  )
}

interface ComposerProps {
  sessionId: string
  disabled: boolean
  running: boolean
  /** Finds a citation's quote in the transcript. */
  onShowSource: (quote: string) => void
  usage?: Usage
  /** The skills and commands the agent offers after a `/`. */
  commands: AgentCommand[]
  /** Controls for this session, shown in the row under the text box after attach. */
  actions?: React.ReactNode
}

/** Context used as a percentage, and the cost when the agent reports one. */
function contextLabel({ used, size, cost }: Usage): string {
  const percent = size > 0 ? Math.round((used / size) * 100) : 0
  const spent = cost
    ? ` · ${cost.currency === 'USD' ? '$' : `${cost.currency} `}${cost.amount.toFixed(2)}`
    : ''
  return `${percent}% of context${spent}`
}

/** Under the field: what a picked command takes, and the keys while a turn runs. */
function ComposerFooter(props: { running: boolean; commandHint: string | null }) {
  const { running, commandHint } = props
  if (!running && commandHint === null) return null
  return (
    <div className="agent-composer__footer">
      {commandHint !== null && <p className="agent-composer__hint">{commandHint}</p>}
      {running && <p className="agent-composer__hint">↵ queue · ⌘↵ steer now</p>}
    </div>
  )
}

type AttachmentState = ReturnType<typeof useAttachments>

interface Draft {
  text: string
  set: React.Dispatch<React.SetStateAction<string>>
  attached: AttachedContext
  addAttached: (attached: AttachedContext) => void
}

/** What Enter does: send the prompt, or during a turn queue it (steer with Cmd or Ctrl). */
function useSender(
  { sessionId, running }: ComposerProps,
  attachments: AttachmentState,
  draft: Draft
) {
  const [queue, setQueue] = useFollowUpQueue(sessionId)
  const { chatProblem, prompt } = usePrompt(sessionId, draft, attachments.restore)
  const api = window.electronAPI.agents
  const send = (text: string, steer: boolean): void => {
    useAttachedContextStore.getState().clear(sessionId)
    const images = withImages(attachments.sent())
    attachments.clear()
    if (!running) {
      recordUse('core.agent.send', 'shortcut')
      prompt(text, images)
    } else if (steer) {
      recordUse('core.agent.steer', 'shortcut')
      void api.steer({ sessionId, text, ...images })
    } else {
      recordUse('core.agent.queue', 'shortcut')
      setQueue([...queue, { text, ...images }])
    }
  }
  return {
    queue,
    chatProblem,
    sendNow: queuedSender(sessionId, { queue, setQueue }),
    ...draftActions(draft, send, { queue, setQueue, restore: attachments.restore }),
  }
}

/** A message taken off the box, back in it: its text, and its context as chips. Anything typed
 *  since stays, after it. */
function putBack(draft: Draft, message: string): void {
  const { text, attached } = splitAttachedContext(message)
  draft.set((typed) => (typed === '' ? text : `${text}\n${typed}`))
  draft.addAttached(attached)
}

/** Prompts the agent. A new chat's first message goes to the chat instead, which may start it over
 *  in its folders; when that cannot start, the message goes back in the box and the reason shows. */
function usePrompt(sessionId: string, draft: Draft, restore: Queueing['restore']) {
  const [chatProblem, setChatProblem] = useState<string | null>(null)
  const sendFirst = async (text: string, images?: PromptImage[]): Promise<void> => {
    setChatProblem(null)
    const reason = await sendFirstMessage(sessionId, text, images)
    if (reason === null) return
    setChatProblem(reason)
    putBack(draft, text)
    restore(images ?? [])
  }
  const prompt = (text: string, images: { images?: PromptImage[] }): void => {
    if (useChatContextStore.getState().chats.has(sessionId)) void sendFirst(text, images.images)
    else void window.electronAPI.agents.prompt({ sessionId, text, ...images })
  }
  return { chatProblem, prompt }
}

/** Sends a queued message into the running turn, as Steer does, and takes it off the queue. */
const queuedSender =
  (sessionId: string, { queue, setQueue }: Omit<Queueing, 'restore'>) =>
  (index: number): void => {
    const { text, images } = queue[index]
    setQueue(queue.filter((_, i) => i !== index))
    recordUse('core.agent.steer', 'click')
    void window.electronAPI.agents.steer({ sessionId, text, ...withImages(images ?? []) })
  }

interface Queueing {
  queue: QueuedMessage[]
  setQueue: (messages: QueuedMessage[]) => void
  restore: (images: PromptImage[]) => void
}

function draftActions(
  draft: Draft,
  send: (text: string, steer: boolean) => void,
  { queue, setQueue, restore }: Queueing
) {
  const submit = (steer: boolean): void => {
    const text = draft.text.trim()
    if (!text && !hasAttachedContext(draft.attached)) return
    draft.set('')
    send(promptWithContext(text, draft.attached), steer)
  }
  const remove = (index: number): void => setQueue(queue.filter((_, i) => i !== index))
  const edit = (index: number): void => {
    putBack(draft, queue[index].text)
    restore(queue[index].images ?? [])
    remove(index)
  }
  return { submit, remove, edit }
}

function AttachButton(props: { disabled: boolean; onFiles: (files: File[]) => void }) {
  const fileInput = useRef<HTMLInputElement>(null)
  return (
    <>
      <IconButton
        icon={Paperclip}
        label="Add an image"
        disabled={props.disabled}
        onClick={() => fileInput.current?.click()}
      />
      <input
        ref={fileInput}
        type="file"
        hidden
        multiple
        aria-label="Attach an image"
        accept={IMAGE_TYPES.join(',')}
        onChange={(e) => {
          props.onFiles(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
    </>
  )
}

function TurnButtons(props: { onSteer: () => void; onStop: () => void }) {
  return (
    <>
      <Button icon={CornerDownLeft} onClick={props.onSteer}>
        Steer
      </Button>
      <Button icon={Square} onClick={props.onStop}>
        Stop
      </Button>
    </>
  )
}

/** Enter sends and Shift+Enter stays a newline; Cmd or Ctrl asks to steer. */
function submitOnEnter(e: React.KeyboardEvent, submit: (steer: boolean) => void): void {
  if (e.key !== 'Enter' || e.shiftKey) return
  e.preventDefault()
  submit(e.metaKey || e.ctrlKey)
}

type SlashMenu = ReturnType<typeof useSlashMenu>

/** The combobox state of the field, which owns the keys of the `/` menu. */
const comboboxOf = (menu: SlashMenu) =>
  ({
    role: 'combobox',
    'aria-autocomplete': 'list',
    'aria-expanded': menu.open,
    'aria-controls': menu.id,
    'aria-activedescendant': menu.open ? menu.options[menu.highlight].id : undefined,
  }) as const

/** Images dropped on the box are attached; a dragged session or citation is left to the drop zone. */
function dropImages(e: React.DragEvent, onFiles: (files: File[]) => void): void {
  if (isContextDrag(e)) return
  e.preventDefault()
  onFiles(imagesOf(e.dataTransfer.files))
}

type ComposerInputProps = {
  draft: Draft
  disabled: boolean
  menu: SlashMenu
  onSubmit: (steer: boolean) => void
  onFiles: (files: File[]) => void
}

function ComposerInput(props: ComposerInputProps & { onScroll: (scrollTop: number) => void }) {
  const { onFiles, menu } = props
  return (
    <textarea
      aria-label="Message the agent"
      {...comboboxOf(menu)}
      className="agent-composer__input"
      placeholder="Ask anything. Type / for skills and commands"
      rows={2}
      value={props.draft.text}
      disabled={props.disabled}
      onChange={(e) => props.draft.set(e.target.value)}
      onKeyDown={(e) => menu.onKeyDown(e) || submitOnEnter(e, props.onSubmit)}
      onPaste={(e) => onFiles(imagesOf(e.clipboardData.files))}
      onDrop={(e) => dropImages(e, onFiles)}
      onDragOver={(e) => !isContextDrag(e) && e.preventDefault()}
      onScroll={(e) => props.onScroll(e.currentTarget.scrollTop)}
    />
  )
}

/** The draft as marked runs, drawn behind the box's clear text. */
function MarkedDraft(props: { text: string; commands: AgentCommand[] }) {
  return composerMarks(props.text, props.commands).map((segment, index) => (
    <span key={index} className={`agent-composer__mark--${segment.kind}`}>
      {segment.text}
    </span>
  ))
}

/** The box over a layer that draws the draft again with skills and code marked. */
function ComposerText(props: ComposerInputProps & { commands: AgentCommand[] }) {
  const { commands, ...input } = props
  const layer = useRef<HTMLDivElement>(null)
  const follow = (scrollTop: number) => {
    if (layer.current) layer.current.scrollTop = scrollTop
  }
  return (
    <div className="agent-composer__text">
      <div ref={layer} className="agent-composer__marks" aria-hidden="true">
        <MarkedDraft text={input.draft.text} commands={commands} />
        {/* A box ending in a newline shows an empty last line; a div shows it only with text on it. */}{' '}
      </div>
      <ComposerInput {...input} onScroll={follow} />
    </div>
  )
}

const carriedSessionIds = (thread: WorkThread): string[] =>
  thread.lanes.flatMap((lane) => lane.sessionIds)

/** The held thread carries this tab and nothing else, so a drop would attach nothing. */
function carriesOnlyTab(thread: WorkThread | null, sessionId: string): boolean {
  if (thread === null) return false
  const carried = carriedSessionIds(thread)
  return carried.includes(sessionId) && carried.every((id) => id === sessionId)
}

/** The composer takes sessions dragged from the sidebar, Home, the Inbox, or the tab bar as context,
 *  and adds a dragged card with no session to the message as text. */
function useContextDrop(sessionId: string, onText: (text: string) => void) {
  const [dragOver, setDragOver] = useState(false)
  const tabOver = useTabDragStore(
    (s) => s.overContextDrop === sessionId && s.sessionId !== sessionId
  )
  const [held, setHeld] = useState<WorkThread | null>(null)
  const onlyTab = (e: React.DragEvent): boolean =>
    carriesOnlyTab(heldThreadOf(e.dataTransfer.types), sessionId)
  const handlers = {
    onDragOver: (e: React.DragEvent) => {
      if (!isContextDrag(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = onlyTab(e) ? 'none' : 'copy'
      setHeld(heldThreadOf(e.dataTransfer.types))
      setDragOver(true)
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false)
    },
    onDrop: (e: React.DragEvent) => {
      if (!isContextDrag(e)) return
      e.preventDefault()
      setDragOver(false)
      if (isCardTextDrag(e)) return onText(e.dataTransfer.getData('text/plain'))
      if (onlyTab(e)) return
      void attachSessions(sessionId, e.dataTransfer.getData(SESSION_DRAG_TYPE).split('\n'))
    },
  }
  return { dropping: dragOver || tabOver, held: dragOver ? held : null, handlers }
}

/** The names of the held thread's sessions, other than this tab. */
function namesToAttach(thread: WorkThread, sessionId: string): string {
  const others = carriedSessionIds(thread).filter((id) => id !== sessionId)
  const names = others
    .map((id) => thread.sessions.find((facts) => facts.sessionId === id)?.name)
    .filter((name) => name !== undefined)
  return `${names.length} ${names.length === 1 ? 'session' : 'sessions'}: ${names.join(', ')}`
}

/** What a drop here attaches: the held thread by name, or the one session a drag carries. */
function DropHint(props: { sessionId: string; thread: WorkThread | null }) {
  const { thread } = props
  if (thread === null) return <>Drop to attach this session as context</>
  if (carriedSessionIds(thread).length === 0) {
    return <>{`Drop to add ${thread.title} to your message`}</>
  }
  if (carriesOnlyTab(thread, props.sessionId)) {
    return <>This is the agent you are dragging; nothing to attach</>
  }
  return (
    <span className="agent-composer__drop-text">
      <span>{`Drop to attach ${thread.title}`}</span>
      <span className="agent-composer__drop-sessions">
        {namesToAttach(thread, props.sessionId)}
      </span>
    </span>
  )
}

interface DropZoneProps {
  sessionId: string
  onText: (text: string) => void
  children: React.ReactNode
}

function ContextDropZone(props: DropZoneProps) {
  const { dropping, held, handlers } = useContextDrop(props.sessionId, props.onText)
  return (
    <div
      className={`agent-composer${dropping ? ' agent-composer--drop' : ''}`}
      role="group"
      aria-label="Message composer"
      data-context-drop={props.sessionId}
      {...handlers}
    >
      {dropping && (
        <div className="agent-composer__drop">
          <MessagesSquare aria-hidden />
          <DropHint sessionId={props.sessionId} thread={held} />
        </div>
      )}
      {props.children}
    </div>
  )
}

function useDraft(sessionId: string): Draft {
  const [text, set] = useState('')
  const attached = useAttachedContextStore(attachedOf(sessionId))
  const addAttached = (more: AttachedContext): void => {
    const store = useAttachedContextStore.getState()
    store.addSessions(sessionId, more.sessions)
    more.citations.forEach((citation) => store.addCitation(sessionId, citation))
  }
  return { text, set, attached, addAttached }
}

/** Sends the draft, as Enter would, each time something outside asks this tab to send now. */
function useSendRequests(sessionId: string, submit: (steer: boolean) => void, disabled: boolean) {
  const requests = useAttachedContextStore((s) => s.sendRequests.get(sessionId) ?? 0)
  const handled = useRef(requests)
  useEffect(() => {
    if (requests === handled.current) return
    handled.current = requests
    if (!disabled) submit(false)
  })
}

/** Whether Enter would send anything: typed text or attached context. */
const hasDraft = (draft: Draft): boolean =>
  draft.text.trim() !== '' || hasAttachedContext(draft.attached)

/** Send while idle; Steer and Stop while a turn runs. */
function SendButtons(field: {
  draft: Draft
  props: ComposerProps
  onSubmit: (steer: boolean) => void
}) {
  const { draft, onSubmit } = field
  const { sessionId, disabled, running } = field.props
  if (running && !disabled)
    return (
      <TurnButtons
        onSteer={() => onSubmit(true)}
        onStop={() => void window.electronAPI.agents.cancel({ sessionId })}
      />
    )
  return (
    <IconButton
      icon={ArrowUp}
      label="Send"
      className="agent-composer__send"
      disabled={disabled || !hasDraft(draft)}
      onClick={() => onSubmit(false)}
    />
  )
}

/** A new chat's context row, the text box, then a row with attach, the session's actions, usage and the send buttons. */
function ComposerField(field: {
  draft: Draft
  menu: SlashMenu
  props: ComposerProps
  chatProblem: string | null
  onSubmit: (steer: boolean) => void
  onFiles: (files: File[]) => void
}) {
  const { draft, menu, onSubmit, onFiles, props } = field
  const { disabled, usage } = props
  return (
    <div className="agent-composer__field">
      <ChatContextRow
        sessionId={props.sessionId}
        problem={field.chatProblem}
        onRetry={() => onSubmit(false)}
      />
      <ComposerText {...{ draft, disabled, menu, onSubmit, onFiles }} commands={props.commands} />
      <div className="agent-composer__row">
        <AttachButton disabled={disabled} onFiles={onFiles} />
        {props.actions}
        <div className="agent-composer__end">
          {usage && <span className="agent-composer__usage">{contextLabel(usage)}</span>}
          <SendButtons draft={draft} props={props} onSubmit={onSubmit} />
        </div>
      </div>
    </div>
  )
}

export function Composer(props: ComposerProps): React.JSX.Element {
  const { sessionId, disabled, running } = props
  const draft = useDraft(sessionId)
  const attachments = useAttachments()
  const { queue, chatProblem, sendNow, submit, remove, edit } = useSender(props, attachments, draft)
  useSendRequests(sessionId, submit, disabled)
  const takeFiles = (files: File[]): void => void attachments.add(files)
  const addText = (text: string): void => draft.set(draft.text ? `${draft.text}\n${text}` : text)
  const menu = useSlashMenu(draft.text, props.commands, draft.set)
  return (
    <ContextDropZone sessionId={sessionId} onText={addText}>
      <QueueList messages={queue} onSendNow={sendNow} onEdit={edit} onRemove={remove} />
      <Attachments attachments={attachments}>
        <ContextChips sessionId={sessionId} onShowSource={props.onShowSource} />
      </Attachments>
      <CommandMenu label="Skills and commands" match={draft.text.slice(1)} {...menu} />
      <ComposerField
        {...{ draft, menu, props, chatProblem }}
        onSubmit={submit}
        onFiles={takeFiles}
      />
      <ComposerFooter running={running} commandHint={commandHint(draft.text, props.commands)} />
    </ContextDropZone>
  )
}
