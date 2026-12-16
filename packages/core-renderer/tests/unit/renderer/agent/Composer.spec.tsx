import type { AgentUpdate } from '@terminator/extension-sdk'
import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Composer } from '../../../../src/components/agent/Composer'
import {
  noAttachedContext,
  promptWithContext,
  type AttachedContext,
  type Citation,
} from '../../../../src/components/agent/attached-context'
import type { AgentCommand } from '../../../../src/components/agent/fold-updates'
import { SESSION_DRAG_TYPE } from '../../../../src/components/agent/session-drag'
import { attachedOf, useAttachedContextStore } from '../../../../src/stores/attached-context.store'
import { useSessionStore } from '../../../../src/stores/session.store'
import { useSessionRecordsStore } from '../../../../src/stores/session-records.store'
import { useTabDragStore } from '../../../../src/terminal/tab-drag'
import { useChatContextStore } from '../../../../src/stores/chat-context.store'
import { THREAD_DRAG_TYPE, useDraggedThread } from '../../../../src/components/home/thread-drag'
import type { WorkThread } from '../../../../src/home/work-threads'
import type { SessionFacts } from '../../../../src/sidebar/session-facts'
import type { SessionRecordListing } from '../../../../../core-shared/src/types/index'
import { installElectronApi, pushedEvent } from '../../../../../test-support/src/electron-api'
import { partialFake } from '../../../../../test-support/src/fakes'
import { terminalSessionOf } from '../../../../../test-support/src/renderer-stores'

/** A history reply as main sends it, every update stamped at 0. */
const replyOf = (data: AgentUpdate[]) => ({ data, at: data.map(() => 0) })

const recordUse = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/usage/record', () => ({ recordUse }))

const sendFirstMessage = vi.hoisted(() => vi.fn())
vi.mock('../../../../src/terminal/chat', () => ({ sendFirstMessage }))

const agents = {
  history: vi.fn(),
  prompt: vi.fn(),
  cancel: vi.fn(),
  steer: vi.fn(),
  queueSet: vi.fn(),
  queueGet: vi.fn(),
}
const queues = pushedEvent<[{ sessionId: string; messages: Array<{ text: string }> }]>()
const onShowSource = vi.fn()

const DROP_HINT = 'Drop to attach this session as context'
const LOGIN_TRANSCRIPT = '/t/login.jsonl'

function seedSessions(): void {
  const login = terminalSessionOf({ id: 'login', projectId: 'p1', tabTitle: 'Fix the login test' })
  useSessionStore.setState({
    sessions: new Map([
      ['agent-1', terminalSessionOf({ id: 'agent-1', projectId: 'p1', surface: 'agent' })],
      ['login', login],
    ]),
    terminalInstances: new Map(),
  })
  const agent = partialFake<NonNullable<SessionRecordListing['agent']>>({
    agentId: 'claude',
    transcriptPath: LOGIN_TRANSCRIPT,
  })
  const record = partialFake<SessionRecordListing>({ tabTitle: 'Fix the login test', agent })
  useSessionRecordsStore.setState({ records: new Map([['login', record]]) })
}

beforeEach(() => {
  vi.clearAllMocks()
  agents.history.mockResolvedValue(replyOf([]))
  agents.prompt.mockResolvedValue({ data: { stopReason: 'end_turn' } })
  agents.steer.mockResolvedValue({ data: true })
  agents.queueSet.mockResolvedValue({ data: true })
  agents.queueGet.mockResolvedValue({ data: [] })
  installElectronApi({ agents: { ...agents, onQueueChanged: queues.addListener } })
  useAttachedContextStore.setState({ byTab: new Map(), sendRequests: new Map() })
  useTabDragStore.setState({ sessionId: null, overSessionId: null, overContextDrop: null })
  useDraggedThread.setState({ thread: null })
  useChatContextStore.setState({ chats: new Map() })
  seedSessions()
})

async function mountComposer(running = false, commands: AgentCommand[] = []): Promise<void> {
  render(
    <Composer
      sessionId="agent-1"
      running={running}
      onShowSource={onShowSource}
      commands={commands}
    />
  )
  await act(async () => {})
}

const box = (): HTMLTextAreaElement => screen.getByLabelText('Message the agent')
const composer = (): HTMLElement => screen.getByRole('group', { name: 'Message composer' })
const attached = (): AttachedContext => attachedOf('agent-1')(useAttachedContextStore.getState())

const sessionDrag = (ids: string, types = [SESSION_DRAG_TYPE]) => ({
  types,
  getData: (type: string) => (type === SESSION_DRAG_TYPE ? ids : ''),
  files: [],
  dropEffect: 'none',
})

async function dropSession(target: Element = composer()): Promise<void> {
  fireEvent.drop(target, { dataTransfer: sessionDrag('login') })
  await screen.findByText('Fix the login test')
}

describe('Composer — dragging a session over it', () => {
  it('shows the drop state and asks for a copy while a session is over it', async () => {
    await mountComposer()
    const dataTransfer = sessionDrag('login')
    fireEvent.dragOver(composer(), { dataTransfer })
    expect(screen.getByText(DROP_HINT)).toBeTruthy()
    expect(dataTransfer.dropEffect).toBe('copy')
    fireEvent.dragLeave(composer(), { relatedTarget: document.body })
    expect(screen.queryByText(DROP_HINT)).toBeNull()
  })

  it('shows no drop state for a file drag', async () => {
    await mountComposer()
    fireEvent.dragOver(composer(), { dataTransfer: { types: ['Files'], files: [] } })
    expect(screen.queryByText(DROP_HINT)).toBeNull()
  })

  it('shows the drop state while another tab is dragged over it, not its own tab', async () => {
    await mountComposer()
    act(() => useTabDragStore.setState({ sessionId: 'login', overContextDrop: 'agent-1' }))
    expect(screen.getByText(DROP_HINT)).toBeTruthy()
    act(() => useTabDragStore.setState({ sessionId: 'agent-1', overContextDrop: 'agent-1' }))
    expect(screen.queryByText(DROP_HINT)).toBeNull()
  })
})

const facts = (sessionId: string, name: string) => partialFake<SessionFacts>({ sessionId, name })

function holdThread(sessionIds: string[]): void {
  const thread = partialFake<WorkThread>({
    title: 'Rate limits',
    lanes: [partialFake<WorkThread['lanes'][number]>({ sessionIds })],
    sessions: [facts('login', 'Fix the login test'), facts('agent-1', 'Rate limit agent')],
  })
  useDraggedThread.setState({ thread })
}

const threadDrag = (ids: string) => sessionDrag(ids, [SESSION_DRAG_TYPE, THREAD_DRAG_TYPE])

describe('Composer — dragging a Home row or an Inbox card over it', () => {
  it('names the held thread and the sessions it attaches, leaving out this tab', async () => {
    await mountComposer()
    holdThread(['login', 'agent-1'])
    const dataTransfer = threadDrag('login\nagent-1')
    fireEvent.dragOver(composer(), { dataTransfer })
    expect(screen.getByText('Drop to attach Rate limits')).toBeTruthy()
    expect(screen.getByText('1 session: Fix the login test')).toBeTruthy()
    expect(screen.queryByText(/Rate limit agent/)).toBeNull()
    expect(dataTransfer.dropEffect).toBe('copy')
  })

  it('refuses a held thread whose only session is this tab, and a drop attaches nothing', async () => {
    await mountComposer()
    holdThread(['agent-1'])
    const dataTransfer = threadDrag('agent-1')
    fireEvent.dragOver(composer(), { dataTransfer })
    expect(screen.getByText('This is the agent you are dragging; nothing to attach')).toBeTruthy()
    expect(dataTransfer.dropEffect).toBe('none')
    fireEvent.drop(composer(), { dataTransfer })
    await act(async () => {})
    expect(attached()).toBe(noAttachedContext)
  })
})

const cardText = 'Rate limits · API-12\nPull request: https://github.com/acme/api/pull/12'

/** A held Inbox card with no session: it carries only its text. */
function cardDrag() {
  holdThread([])
  return {
    types: [THREAD_DRAG_TYPE, 'text/plain'],
    getData: (type: string) => (type === 'text/plain' ? cardText : ''),
    files: [],
    dropEffect: 'none',
  }
}

describe('Composer — dragging an Inbox card with no session over it', () => {
  it('offers to add the card to the message', async () => {
    await mountComposer()
    const dataTransfer = cardDrag()
    fireEvent.dragOver(composer(), { dataTransfer })
    expect(screen.getByText('Drop to add Rate limits to your message')).toBeTruthy()
    expect(dataTransfer.dropEffect).toBe('copy')
  })

  it('adds the card on a new line after what is typed, and attaches no session', async () => {
    await mountComposer()
    await userEvent.setup().type(box(), 'Look at this')
    fireEvent.drop(box(), { dataTransfer: cardDrag() })
    expect(box().value).toBe(`Look at this\n${cardText}`)
    expect(attached()).toBe(noAttachedContext)
  })
})

describe('Composer — a thread left held by an earlier drag', () => {
  it('ignores it when a single session is dragged', async () => {
    await mountComposer()
    holdThread(['agent-1'])
    const dataTransfer = sessionDrag('login')
    fireEvent.dragOver(composer(), { dataTransfer })
    expect(screen.getByText('Drop to attach this session as context')).toBeTruthy()
    expect(dataTransfer.dropEffect).toBe('copy')
  })
})

describe('Composer — session chips', () => {
  it('drops a session as a chip with its kind, and the drop state goes away', async () => {
    await mountComposer()
    fireEvent.dragOver(composer(), { dataTransfer: sessionDrag('login') })
    await dropSession()
    expect(screen.getByText('session')).toBeTruthy()
    expect(screen.queryByText(DROP_HINT)).toBeNull()
  })

  it('takes a session dropped on the text box, and adds no image problem', async () => {
    await mountComposer()
    await dropSession(box())
    expect(attached().sessions.map((s) => s.sessionId)).toEqual(['login'])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows the branch after the kind when the session has one', async () => {
    await mountComposer()
    const source = { kind: 'transcript', agentId: 'claude', path: LOGIN_TRANSCRIPT } as const
    act(() =>
      useAttachedContextStore
        .getState()
        .addSessions('agent-1', [
          { sessionId: 'login', title: 'Login', branch: 'fix/login', source },
        ])
    )
    expect(screen.getByText('session · fix/login')).toBeTruthy()
  })
})

describe('Composer — removing and naming session chips', () => {
  it('removes a chip', async () => {
    const user = userEvent.setup()
    await mountComposer()
    await dropSession()
    await user.click(screen.getByRole('button', { name: 'Remove Fix the login test' }))
    expect(screen.queryByText('Fix the login test')).toBeNull()
    expect(attached()).toEqual(noAttachedContext)
  })

  it('names a session that brings its text by where the text came from', async () => {
    await mountComposer()
    const source = { kind: 'text', origin: 'terminal', text: 'npm test' } as const
    act(() =>
      useAttachedContextStore
        .getState()
        .addSessions('agent-1', [{ sessionId: 'zsh', title: 'zsh', branch: null, source }])
    )
    expect(screen.getByText('terminal output')).toBeTruthy()
  })
})

const citation: Citation = {
  entryIndex: 4,
  quote: 'and only on network errors and 5xx responses, never on a 4xx',
  comment: 'Also retry on 429',
}

describe('Composer — citation chips', () => {
  beforeEach(() => useAttachedContextStore.getState().addCitation('agent-1', citation))

  it('shows the quote cut short and the comment, and shows the source on click', async () => {
    const user = userEvent.setup()
    await mountComposer()
    const chip = screen.getByRole('button', { name: /and only on network errors/ })
    expect(chip.textContent).toBe('and only on network errors and 5xx respo…Also retry on 429')
    await user.click(chip)
    expect(onShowSource).toHaveBeenCalledWith(citation.quote)
  })

  it('edits the comment from the pencil and shows it on the chip', async () => {
    const user = userEvent.setup()
    await mountComposer()
    await user.click(screen.getByRole('button', { name: 'Edit comment' }))
    const comment = screen.getByLabelText<HTMLTextAreaElement>('Comment on this quote')
    expect(comment.value).toBe('Also retry on 429')
    await user.clear(comment)
    await user.type(comment, 'Wait for Retry-After')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(attached().citations).toEqual([{ ...citation, comment: 'Wait for Retry-After' }])
    expect(screen.getByRole('button', { name: /Wait for Retry-After/ })).toBeTruthy()
    expect(agents.prompt).not.toHaveBeenCalled()
  })

  it('removes a citation', async () => {
    const user = userEvent.setup()
    await mountComposer()
    await user.click(screen.getByRole('button', { name: 'Remove citation' }))
    expect(attached()).toEqual(noAttachedContext)
  })
})

describe('Composer — sending with attached context', () => {
  it('sends the typed text with the context after it, then empties the store', async () => {
    const user = userEvent.setup()
    await mountComposer()
    await dropSession()
    const sent = promptWithContext('Use the same backoff', attached())
    await user.type(box(), 'Use the same backoff')
    await user.keyboard('{Enter}')
    expect(agents.prompt).toHaveBeenCalledWith({ sessionId: 'agent-1', text: sent })
    expect(sent).toContain(LOGIN_TRANSCRIPT)
    expect(attached()).toBe(noAttachedContext)
    expect(screen.queryByText('Fix the login test')).toBeNull()
  })

  it('sends with an empty text box when a chip is attached', async () => {
    const user = userEvent.setup()
    await mountComposer()
    await dropSession()
    const sent = promptWithContext('', attached())
    await user.type(box(), '{Enter}')
    expect(agents.prompt).toHaveBeenCalledWith({ sessionId: 'agent-1', text: sent })
    expect(sent.startsWith('<terminator_context>')).toBe(true)
  })

  it('still sends nothing for an empty box with nothing attached', async () => {
    const user = userEvent.setup()
    await mountComposer()
    await user.type(box(), '{Enter}')
    expect(agents.prompt).not.toHaveBeenCalled()
  })
})

describe('Composer — the Send button', () => {
  const send = (): HTMLButtonElement => screen.getByRole('button', { name: 'Send' })

  it('stays disabled until there is something to send', async () => {
    const user = userEvent.setup()
    await mountComposer()
    expect(send().disabled).toBe(true)
    await user.type(box(), 'Run the tests')
    expect(send().disabled).toBe(false)
  })

  it('sends the draft as Enter does and clears the box', async () => {
    const user = userEvent.setup()
    await mountComposer()
    await user.type(box(), 'Run the tests')
    await user.click(send())
    expect(agents.prompt).toHaveBeenCalledWith({ sessionId: 'agent-1', text: 'Run the tests' })
    expect(box().value).toBe('')
  })

  it('gives way to Stop while a turn runs, which cancels the turn', async () => {
    const user = userEvent.setup()
    await mountComposer(true)
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Steer' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    expect(agents.cancel).toHaveBeenCalledWith({ sessionId: 'agent-1' })
  })

  it('shows the queue and steer keys inside the field while a turn runs', async () => {
    await mountComposer(true)
    expect(within(composer()).getByText('↵ queue · ⌘↵ steer now')).toBeTruthy()
  })
})

describe('Composer — actions', () => {
  it('shows the actions it is given inside the composer', async () => {
    render(
      <Composer
        sessionId="agent-1"
        running={false}
        onShowSource={onShowSource}
        commands={[]}
        actions={<button type="button">Babysit PR</button>}
      />
    )
    await act(async () => {})
    expect(within(composer()).getByRole('button', { name: 'Babysit PR' })).toBeTruthy()
  })
})

describe('Composer — steering and queueing with attached context', () => {
  it('steers with the context, then empties the store', async () => {
    const user = userEvent.setup()
    await mountComposer(true)
    await dropSession()
    const sent = promptWithContext('Use vitest', attached())
    await user.type(box(), 'Use vitest')
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    expect(agents.steer).toHaveBeenCalledWith({ sessionId: 'agent-1', text: sent })
    expect(attached()).toBe(noAttachedContext)
  })

  it('queues with the context, then empties the store', async () => {
    const user = userEvent.setup()
    await mountComposer(true)
    await dropSession()
    const sent = promptWithContext('Then lint', attached())
    await user.type(box(), 'Then lint')
    await user.keyboard('{Enter}')
    expect(agents.queueSet).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      messages: [{ text: sent }],
    })
    expect(attached()).toBe(noAttachedContext)
  })
})

describe('Composer — the queue list', () => {
  it('shows a queued message as its typed text and how many items it carries', async () => {
    const user = userEvent.setup()
    await mountComposer(true)
    await dropSession()
    await user.type(box(), 'Then lint')
    await user.keyboard('{Enter}')
    expect(screen.getByText('Then lint · 1 attached')).toBeTruthy()
  })

  it('shows a queue set before the tab opened as numbered rows with their actions', async () => {
    agents.queueGet.mockResolvedValue({ data: [{ text: 'Plain follow-up' }] })
    await mountComposer(true)
    const queued = screen.getByRole('list', { name: 'Sends after this turn' })
    const row = within(queued).getByRole('listitem')
    expect(within(row).getByText('1')).toBeTruthy()
    expect(within(row).getByText('Plain follow-up')).toBeTruthy()
    expect(within(row).getByRole('button', { name: 'Send now Plain follow-up' })).toBeTruthy()
    expect(within(row).getByRole('button', { name: 'Edit Plain follow-up' })).toBeTruthy()
    expect(within(row).getByRole('button', { name: 'Remove Plain follow-up' })).toBeTruthy()
  })
})

describe('Composer — editing a queued message', () => {
  it('puts the text back in the box and the chip back above it on Edit', async () => {
    const user = userEvent.setup()
    await mountComposer(true)
    await dropSession()
    await user.type(box(), 'Then lint')
    await user.keyboard('{Enter}')
    await user.click(screen.getByRole('button', { name: 'Edit Then lint' }))
    expect(box().value).toBe('Then lint')
    expect(attached().sessions.map((s) => s.sessionId)).toEqual(['login'])
    expect(screen.getByText('Fix the login test')).toBeTruthy()
    expect(agents.queueSet).toHaveBeenLastCalledWith({ sessionId: 'agent-1', messages: [] })
  })
})

describe('Composer — sending a queued message now', () => {
  it('sends a queued message into the running turn on Send now, with its images, and keeps the rest queued', async () => {
    const user = userEvent.setup()
    const image = { mimeType: 'image/png', data: 'aGk=' }
    agents.queueGet.mockResolvedValue({
      data: [{ text: 'Then lint' }, { text: 'Use this', images: [image] }],
    })
    await mountComposer(true)
    await user.click(screen.getByRole('button', { name: 'Send now Use this' }))
    expect(agents.steer.mock.calls).toEqual([
      [{ sessionId: 'agent-1', text: 'Use this', images: [image] }],
    ])
    expect(agents.queueSet).toHaveBeenLastCalledWith({
      sessionId: 'agent-1',
      messages: [{ text: 'Then lint' }],
    })
    expect(
      within(screen.getByRole('list', { name: 'Sends after this turn' })).getAllByRole('listitem')
    ).toHaveLength(1)
  })
})

describe('Composer — editing a queued message beside attached chips', () => {
  it('keeps the chips already above the box and adds the queued ones', async () => {
    const user = userEvent.setup()
    const quote: Citation = { entryIndex: 2, quote: 'only on 5xx', comment: 'and 429' }
    const queued = promptWithContext('Then lint', { ...noAttachedContext, citations: [quote] })
    agents.queueGet.mockResolvedValue({ data: [{ text: queued }] })
    await mountComposer(true)
    await dropSession()
    await user.click(screen.getByRole('button', { name: 'Edit Then lint' }))
    expect(attached().sessions.map((s) => s.sessionId)).toEqual(['login'])
    expect(attached().citations).toEqual([quote])
  })
})

describe('Composer — images', () => {
  it('still takes an image dropped on the text box', async () => {
    await mountComposer()
    const png = new File(['x'], 'shot.png', { type: 'image/png' })
    fireEvent.drop(box(), { dataTransfer: { types: ['Files'], files: [png] } })
    expect(await screen.findByRole('button', { name: 'Remove shot.png' })).toBeTruthy()
    expect(attached()).toBe(noAttachedContext)
  })
})

const twoKilobytes = (name: string): File =>
  new File(['x'.repeat(2048)], name, { type: 'image/png' })

describe('Composer — image tiles', () => {
  it('shows each image as a removable tile named in its tooltip, and the count and size in the bar', async () => {
    await mountComposer()
    const files = [twoKilobytes('shot.png'), twoKilobytes('mock.png')]
    fireEvent.drop(box(), { dataTransfer: { types: ['Files'], files } })
    expect(await screen.findByRole('button', { name: 'Remove mock.png' })).toBeTruthy()
    expect(screen.getByTitle('shot.png · 2 KB')).toBeTruthy()
    expect(screen.getByText('2 images · 4 KB')).toBeTruthy()
  })

  it('takes a tile away with its remove button', async () => {
    const user = userEvent.setup()
    await mountComposer()
    fireEvent.drop(box(), { dataTransfer: { types: ['Files'], files: [twoKilobytes('shot.png')] } })
    await user.click(await screen.findByRole('button', { name: 'Remove shot.png' }))
    expect(screen.queryByTitle('shot.png · 2 KB')).toBeNull()
    expect(screen.queryByText('1 image · 2 KB')).toBeNull()
  })
})

const withFilePath = (path: string): void => {
  installElectronApi({
    agents: { ...agents, onQueueChanged: queues.addListener },
    getFilePath: () => path,
  })
}

// Invalid UTF-8, so it cannot go as text and travels as a path.
const binaryPdf = (): File =>
  new File([new Uint8Array([0xff, 0xfe, 0x00])], 'design-notes.pdf', { type: 'application/pdf' })

const packageJson = (): File =>
  new File(['{"name":"terminator"}'], 'package.json', { type: 'application/json' })

describe('Composer — a file that is not an image tile', () => {
  it('attaches a PDF picked with the paperclip as a chip that holds its path', async () => {
    const user = userEvent.setup()
    withFilePath('/Users/me/design-notes.pdf')
    await mountComposer()
    const pdf = binaryPdf()
    await user.upload(screen.getByLabelText('Attach files', { selector: 'input' }), pdf)
    expect(await screen.findByRole('button', { name: 'Remove design-notes.pdf' })).toBeTruthy()
    expect(attached().files).toEqual([
      {
        name: 'design-notes.pdf',
        type: 'application/pdf',
        size: 3,
        source: { kind: 'path', path: '/Users/me/design-notes.pdf' },
      },
    ])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('attaches an image over 5 MB as a file chip, not a tile', async () => {
    const user = userEvent.setup()
    withFilePath('/Users/me/huge.png')
    await mountComposer()
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'huge.png', { type: 'image/png' })
    await user.upload(screen.getByLabelText('Attach files', { selector: 'input' }), big)
    expect(await screen.findByRole('button', { name: 'Remove huge.png' })).toBeTruthy()
    expect(attached().files.map((file) => file.name)).toEqual(['huge.png'])
    expect(screen.queryByRole('img', { name: 'huge.png' })).toBeNull()
  })
})

describe('Composer — a file with no path', () => {
  it('says the file is not on disk, and the line goes on Dismiss', async () => {
    const user = userEvent.setup()
    withFilePath('')
    await mountComposer()
    const pdf = binaryPdf()
    await user.upload(screen.getByLabelText('Attach files', { selector: 'input' }), pdf)
    expect((await screen.findByRole('alert')).textContent).toBe(
      "design-notes.pdf isn't a file on disk, so the agent can't read it. Save it as a file, then attach that."
    )
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('Composer — the paperclip', () => {
  it('names the paperclip for any file', async () => {
    await mountComposer()
    expect(screen.getByRole('button', { name: 'Attach files' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Add an image' })).toBeNull()
  })
})

describe('Composer — files dropped on it', () => {
  it('shows a dropped JSON file as a chip with a remove button and no alert', async () => {
    await mountComposer()
    fireEvent.drop(box(), { dataTransfer: { types: ['Files'], files: [packageJson()] } })
    expect(await screen.findByText('package.json')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remove package.json' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows the size of the file in KB on its chip', async () => {
    await mountComposer()
    fireEvent.drop(box(), { dataTransfer: { types: ['Files'], files: [packageJson()] } })
    expect(await screen.findByText('1 KB')).toBeTruthy()
  })

  it('shows a dropped PNG as a tile and a dropped JSON file as a chip together', async () => {
    await mountComposer()
    const files = [twoKilobytes('shot.png'), packageJson()]
    fireEvent.drop(box(), { dataTransfer: { types: ['Files'], files } })
    expect(await screen.findByRole('button', { name: 'Remove package.json' })).toBeTruthy()
    expect(await screen.findByRole('button', { name: 'Remove shot.png' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'shot.png' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('Composer — taking a file chip away', () => {
  it('takes the chip away with its remove button', async () => {
    const user = userEvent.setup()
    await mountComposer()
    fireEvent.drop(box(), { dataTransfer: { types: ['Files'], files: [packageJson()] } })
    await user.click(await screen.findByRole('button', { name: 'Remove package.json' }))
    expect(screen.queryByText('package.json')).toBeNull()
    expect(attached().files).toEqual([])
  })
})

describe('Composer — pasting', () => {
  it('attaches a file pasted into the text box', async () => {
    const user = userEvent.setup()
    await mountComposer()
    await user.click(box())
    const clipboard = { files: [packageJson()], types: ['Files'], getData: () => '' }
    await user.paste(clipboard as unknown as DataTransfer)
    expect(await screen.findByRole('button', { name: 'Remove package.json' })).toBeTruthy()
  })

  it('keeps the name of a pasted file out of the text box', async () => {
    const user = userEvent.setup()
    await mountComposer()
    await user.click(box())
    // Finder puts the file's name on the clipboard as text beside the file itself.
    const getData = (type: string) => (type.startsWith('text') ? 'package.json' : '')
    const clipboard = { files: [packageJson()], types: ['Files', 'text/plain'], getData }
    await user.paste(clipboard as unknown as DataTransfer)
    expect(await screen.findByRole('button', { name: 'Remove package.json' })).toBeTruthy()
    expect(box().value).toBe('')
  })

  it('lets plain text paste as usual', async () => {
    const user = userEvent.setup()
    await mountComposer()
    await user.click(box())
    await user.paste('retry on 429')
    expect(box().value).toBe('retry on 429')
  })
})

describe('Composer — sending a file', () => {
  it('sends a message that holds only a file, with its <files> block in the prompt', async () => {
    const user = userEvent.setup()
    await mountComposer()
    fireEvent.drop(box(), { dataTransfer: { types: ['Files'], files: [packageJson()] } })
    await screen.findByText('package.json')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(agents.prompt).toHaveBeenCalledOnce()
    const { text } = agents.prompt.mock.calls[0][0]
    expect(text).toContain('<files>')
    expect(text).toContain('package.json')
    expect(screen.queryByText('package.json')).toBeNull()
  })

  it('counts an attached file in a queued message', async () => {
    const user = userEvent.setup()
    await mountComposer(true)
    await user.type(box(), 'look')
    fireEvent.drop(box(), { dataTransfer: { types: ['Files'], files: [packageJson()] } })
    await screen.findByText('package.json')
    await user.keyboard('{Enter}')
    expect(await screen.findByText('look · 1 attached')).toBeTruthy()
  })
})

const heldItems = (...types: string[]) => ({
  types: ['Files'],
  items: types.map((type) => ({ kind: 'file', type })),
  files: [],
})

const SECOND_LINE = 'Images go as pictures. Every other file goes as context.'

describe('Composer — dragging files over it', () => {
  it('offers to attach a JSON file, and says what each kind becomes', async () => {
    await mountComposer()
    fireEvent.dragOver(composer(), { dataTransfer: heldItems('application/json') })
    expect(screen.getByText('Drop to attach 1 file')).toBeTruthy()
    expect(screen.getByText(SECOND_LINE)).toBeTruthy()
  })

  it('counts several files in the plural', async () => {
    await mountComposer()
    fireEvent.dragOver(composer(), { dataTransfer: heldItems('', 'text/plain', 'application/pdf') })
    expect(screen.getByText('Drop to attach 3 files')).toBeTruthy()
  })

  it('names the images and the other files held together', async () => {
    await mountComposer()
    fireEvent.dragOver(composer(), { dataTransfer: heldItems('image/png', 'application/json') })
    expect(screen.getByText('Drop to attach 1 image and 1 file')).toBeTruthy()
    fireEvent.dragOver(composer(), {
      dataTransfer: heldItems('image/png', 'image/gif', 'application/json', ''),
    })
    expect(screen.getByText('Drop to attach 2 images and 2 files')).toBeTruthy()
  })

  it('counts an image of a type that is not a tile type as a file', async () => {
    await mountComposer()
    fireEvent.dragOver(composer(), { dataTransfer: heldItems('image/svg+xml') })
    expect(screen.getByText('Drop to attach 1 file')).toBeTruthy()
  })
})

describe('Composer — what the agent view passes in', () => {
  it('shows the context it is given inside the composer', async () => {
    render(
      <Composer
        sessionId="agent-1"
        running={false}
        onShowSource={onShowSource}
        commands={[]}
        context={<span>Environment ready</span>}
      />
    )
    await act(async () => {})
    expect(within(composer()).getByText('Environment ready')).toBeTruthy()
  })
})

describe('Composer — placeholder and usage', () => {
  it('uses the placeholder it is given', async () => {
    render(
      <Composer
        sessionId="agent-1"
        running={false}
        onShowSource={onShowSource}
        commands={[]}
        placeholder="Or tell the agent what to do instead"
      />
    )
    await act(async () => {})
    expect(box().placeholder).toBe('Or tell the agent what to do instead')
  })

  it('shows the context used and the cost', async () => {
    render(
      <Composer
        sessionId="agent-1"
        running={false}
        onShowSource={onShowSource}
        commands={[]}
        usage={{ used: 23, size: 100, cost: { amount: 0.42, currency: 'USD' } }}
      />
    )
    await act(async () => {})
    expect(within(composer()).getByText('23% context · $0.42')).toBeTruthy()
  })
})

const COMMANDS: AgentCommand[] = [
  {
    name: 'at:research',
    description: 'Turn a brief into a design document',
    hint: 'brief or path',
  },
  { name: 'at:review', description: 'Review the branch', hint: null },
  { name: 'compact', description: 'Clear history but keep a summary', hint: null },
]

const skillsMenu = () => screen.queryByRole('listbox', { name: 'Skills and commands' })
const optionNames = (): string[] =>
  screen.getAllByRole('option').map((option) => option.textContent ?? '')

const highlighted = (): HTMLElement => screen.getByRole('option', { selected: true })

describe('Composer — listing skills and commands after a slash', () => {
  it('lists every command, in the agent order, when the draft is a bare slash', async () => {
    await mountComposer(false, COMMANDS)
    await userEvent.setup().type(box(), '/')
    expect(skillsMenu()).toBeTruthy()
    expect(optionNames()).toEqual([
      '/at:researchTurn a brief into a design documentbrief or path',
      '/at:reviewReview the branch',
      '/compactClear history but keep a summary',
    ])
    expect(box().getAttribute('aria-expanded')).toBe('true')
  })

  it('keeps only the commands that start with the typed name, case ignored', async () => {
    await mountComposer(false, COMMANDS)
    await userEvent.setup().type(box(), '/AT:RE')
    expect(optionNames()).toEqual([
      '/at:researchTurn a brief into a design documentbrief or path',
      '/at:reviewReview the branch',
    ])
  })

  it('marks the typed part of the name', async () => {
    await mountComposer(false, COMMANDS)
    await userEvent.setup().type(box(), '/at:res')
    expect(optionNames()).toEqual(['/at:researchTurn a brief into a design documentbrief or path'])
    expect(screen.getByText('at:res', { selector: 'mark' })).toBeTruthy()
  })
})

describe('Composer — marks in the draft', () => {
  it('draws the draft behind the box with the skill and inline code marked', async () => {
    await mountComposer(false, COMMANDS)
    await userEvent.setup().type(box(), '/compact keep `useTabs`')
    expect(screen.getByText('/compact', { selector: '.agent-composer__mark--skill' })).toBeTruthy()
    expect(screen.getByText('`useTabs`', { selector: '.agent-composer__mark--code' })).toBeTruthy()
    expect(box()).toHaveProperty('value', '/compact keep `useTabs`')
  })
})

describe('Composer — no skills menu', () => {
  it('shows no menu when the agent offers no commands', async () => {
    await mountComposer(false, [])
    await userEvent.setup().type(box(), '/')
    expect(skillsMenu()).toBeNull()
    expect(box().getAttribute('aria-expanded')).toBe('false')
  })

  it('shows no menu once a space follows the name, nor when no command matches', async () => {
    await mountComposer(false, COMMANDS)
    const user = userEvent.setup()
    await user.type(box(), '/compact now')
    expect(skillsMenu()).toBeNull()
    await user.clear(box())
    await user.type(box(), '/zzz')
    expect(skillsMenu()).toBeNull()
  })
})

describe('Composer — moving through the skills menu', () => {
  it('moves the highlight with the arrows, wrapping at both ends', async () => {
    await mountComposer(false, COMMANDS)
    const user = userEvent.setup()
    await user.type(box(), '/')
    expect(highlighted().textContent).toContain('/at:research')
    await user.keyboard('{ArrowDown}')
    expect(highlighted().textContent).toContain('/at:review')
    expect(box().getAttribute('aria-activedescendant')).toBe(highlighted().id)
    await user.keyboard('{ArrowUp}{ArrowUp}')
    expect(highlighted().textContent).toContain('/compact')
  })
})

describe('Composer — picking from the skills menu', () => {
  it('completes the highlighted command with a trailing space on Tab and closes', async () => {
    await mountComposer(false, COMMANDS)
    const user = userEvent.setup()
    await user.type(box(), '/at')
    await user.keyboard('{ArrowDown}{Tab}')
    expect(box().value).toBe('/at:review ')
    expect(skillsMenu()).toBeNull()
    expect(box().getAttribute('aria-expanded')).toBe('false')
  })

  it('completes on Enter while the menu is open and sends nothing', async () => {
    await mountComposer(false, COMMANDS)
    await userEvent.setup().type(box(), '/comp{Enter}')
    expect(box().value).toBe('/compact ')
    expect(agents.prompt).not.toHaveBeenCalled()
  })

  it('shows what to type after a completed command that takes input', async () => {
    await mountComposer(false, COMMANDS)
    await userEvent.setup().type(box(), '/at:res{Tab}')
    expect(screen.getByText('/at:research brief or path')).toBeTruthy()
  })
})

describe('Composer — sending past the skills menu', () => {
  it('closes on Escape and keeps the text, then Enter sends it', async () => {
    await mountComposer(false, COMMANDS)
    const user = userEvent.setup()
    await user.type(box(), '/comp{Escape}')
    expect(skillsMenu()).toBeNull()
    expect(box().value).toBe('/comp')
    await user.keyboard('{Enter}')
    expect(agents.prompt).toHaveBeenCalledWith({ sessionId: 'agent-1', text: '/comp' })
  })

  it('sends the completed command and its input on Enter once the menu has closed', async () => {
    await mountComposer(false, COMMANDS)
    await userEvent.setup().type(box(), '/at:res{Tab}docs/brief.md{Enter}')
    expect(agents.prompt).toHaveBeenCalledWith({
      sessionId: 'agent-1',
      text: '/at:research docs/brief.md',
    })
  })
})

describe('Composer — the skills menu and modifier keys', () => {
  it('steers with Cmd+Enter while the menu is open, as it would without the menu', async () => {
    await mountComposer(true, COMMANDS)
    const user = userEvent.setup()
    await user.type(box(), '/comp')
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    expect(agents.steer).toHaveBeenCalledWith({ sessionId: 'agent-1', text: '/comp' })
  })
})

describe('Composer — the skills menu when the agent’s list shrinks', () => {
  it('moves the highlight back to the top instead of past the end of the list', async () => {
    const props = { sessionId: 'agent-1', running: false, onShowSource }
    const { rerender } = render(<Composer {...props} commands={COMMANDS} />)
    await act(async () => {})
    const user = userEvent.setup()
    await user.type(box(), '/')
    await user.keyboard('{ArrowUp}')
    rerender(<Composer {...props} commands={COMMANDS.slice(0, 1)} />)
    expect(highlighted().textContent).toContain(`/${COMMANDS[0].name}`)
    await user.keyboard('{Enter}')
    expect(box().value).toBe(`/${COMMANDS[0].name} `)
  })
})

describe('Composer — the first message of a new chat', () => {
  beforeEach(() => useChatContextStore.getState().open('agent-1'))

  it('goes to the chat, not straight to the agent', async () => {
    sendFirstMessage.mockResolvedValue(null)
    await mountComposer()
    await userEvent.type(box(), 'Plan the rate limits{Enter}')
    expect(sendFirstMessage).toHaveBeenCalledWith('agent-1', 'Plan the rate limits', undefined)
    expect(agents.prompt).not.toHaveBeenCalled()
    expect(box().value).toBe('')
  })

  it('shows why it could not start and puts the text back in the box', async () => {
    sendFirstMessage.mockResolvedValue('api-gateway already has feat/limits checked out.')
    await mountComposer()
    await userEvent.type(box(), 'Plan the rate limits{Enter}')
    expect((await screen.findByRole('alert')).textContent).toBe(
      'api-gateway already has feat/limits checked out.'
    )
    expect(box().value).toBe('Plan the rate limits')
  })

  it('keeps what was typed while it waited, after the message it puts back', async () => {
    let answer: (reason: string) => void = () => {}
    sendFirstMessage.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await mountComposer()
    await userEvent.type(box(), 'Plan the rate limits{Enter}')
    await userEvent.type(box(), 'and the docs')
    await act(async () => answer('The agent could not be started.'))
    expect(box().value).toBe('Plan the rate limits\nand the docs')
  })
})
