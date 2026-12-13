import { describe, it, expect, vi, beforeEach } from 'vitest'
import { quickName, type SessionNameSuggestion } from '../../../../core-shared/src/session-names'
import { eventually } from '../../../../test-support/src/eventually'

type Handler = (event: unknown, payload?: unknown) => unknown
const handlers = vi.hoisted(() => new Map<string, Handler>())
const sent = vi.hoisted(() => [] as Array<[string, unknown]>)
const watcher = vi.hoisted(() => ({
  firstPrompt: null as null | ((sessionId: string, prompt: string) => void),
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
  net: {},
}))
vi.mock('../../../src/safe-send', () => ({
  sendToWindow: (_win: unknown, channel: string, data: unknown) => sent.push([channel, data]),
}))
vi.mock('../../../src/storage/settings-store', () => ({ getGlobalSettings: vi.fn() }))
vi.mock('../../../src/agents/ask-watcher', () => ({
  onFirstPrompt: (listener: (sessionId: string, prompt: string) => void) => {
    watcher.firstPrompt = listener
    return () => undefined
  },
}))

const NAMED: SessionNameSuggestion = {
  name: 'Research output layout',
  source: {
    kind: 'gh',
    title: 'Centre the research output',
    url: 'https://github.com/andytavares/terminator/pull/490',
  },
}

const namer = async (prompt: string): Promise<SessionNameSuggestion> =>
  prompt === 'review PR 490' ? NAMED : { name: 'Chat', source: { kind: 'prompt' } }

async function register() {
  const { registerSessionNameHandlers } = await import('../../../src/ipc/sessions.ipc')
  registerSessionNameHandlers({ getWindow: () => null, nameSession: namer, enabled: () => true })
}

beforeEach(() => {
  vi.resetModules()
  handlers.clear()
  sent.length = 0
  watcher.firstPrompt = null
})

describe('sessions:suggest-name', () => {
  it("answers the namer's name and source for the text", async () => {
    await register()
    expect(await handlers.get('sessions:suggest-name')!({}, { text: 'review PR 490' })).toEqual({
      data: NAMED,
    })
  })

  it('refuses a payload with no text', async () => {
    await register()
    const reply = (await handlers.get('sessions:suggest-name')!({}, {})) as { error?: string }
    expect(reply.error).toBeDefined()
  })
})

describe('sessions:named', () => {
  it("sends the quick name of a terminal's first prompt at once, then the namer's name", async () => {
    await register()
    watcher.firstPrompt!('terminal-7', 'review PR 490')
    expect(sent).toEqual([
      [
        'sessions:named',
        { sessionId: 'terminal-7', name: quickName('review PR 490'), source: { kind: 'prompt' } },
      ],
    ])
    await eventually(() =>
      expect(sent.at(-1)).toEqual(['sessions:named', { sessionId: 'terminal-7', ...NAMED }])
    )
  })

  it('names nothing when the setting is off', async () => {
    const nameSession = vi.fn(namer)
    const { registerSessionNameHandlers } = await import('../../../src/ipc/sessions.ipc')
    registerSessionNameHandlers({ getWindow: () => null, nameSession, enabled: () => false })
    watcher.firstPrompt!('terminal-7', 'review PR 490')
    expect(nameSession).not.toHaveBeenCalled()
    expect(sent).toEqual([])
  })
})
