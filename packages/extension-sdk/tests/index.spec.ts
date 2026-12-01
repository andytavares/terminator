import { describe, it, expect, vi } from 'vitest'
import { z } from 'zod'
import {
  createIpcRegistrar,
  dispatchChannel,
  HOME_MEASURES,
  parseTicketKey,
  plural,
  validationError,
  type ChannelSpec,
  type ExtensionAPI,
} from '@terminator/extension-sdk'
import { partialFake } from '../../test-support/src/fakes'

describe('plural', () => {
  it('keeps the word for one and adds an s for any other count', () => {
    expect([0, 1, 2].map((count) => plural(count, 'file'))).toEqual(['files', 'file', 'files'])
  })

  it('uses the plural it is given', () => {
    expect(plural(3, 'entry', 'entries')).toBe('entries')
  })
})

describe('parseTicketKey', () => {
  it.each([
    ['tav-20-pr-overview', 'TAV-20'],
    ['feat/TAV-20-pr-overview', 'TAV-20'],
    ['Fix the cache (ENG-1234)', 'ENG-1234'],
    ['a2b-7 follow-up', 'A2B-7'],
  ])('finds the key in %s', (text, key) => {
    expect(parseTicketKey(text)).toBe(key)
  })

  it.each(['fix/login-redirect', 'no ticket here', 'T-5 too short', ''])(
    'finds no key in %j',
    (text) => {
      expect(parseTicketKey(text)).toBeNull()
    }
  )
})

describe('validationError', () => {
  it("answers VALIDATION_ERROR with the schema's own message", () => {
    const rejected = z.object({ id: z.string() }).safeParse({ id: 7 }).error!

    expect(validationError(rejected)).toEqual({
      error: 'VALIDATION_ERROR',
      message: rejected.message,
    })
  })
})

interface Registered {
  spec: ChannelSpec
  remoteAccessible: boolean | undefined
  dispose: ReturnType<typeof vi.fn>
}

function recordingApi(): { api: ExtensionAPI; registered: Registered[] } {
  const registered: Registered[] = []
  const recordHandler: ExtensionAPI['ipc']['registerHandler'] = (spec, options) => {
    const dispose = vi.fn()
    registered.push({ spec, remoteAccessible: options?.remoteAccessible, dispose })
    return { dispose }
  }
  const channels = partialFake<ExtensionAPI['ipc']>({ registerHandler: recordHandler })
  return { api: partialFake<ExtensionAPI>({ ipc: channels }), registered }
}

const answerWithTheError = (e: unknown): { error: string } => ({ error: String(e) })

function throwDiskFull(): never {
  throw new Error('disk full')
}

const NoteId = z.object({ id: z.string() })

describe('createIpcRegistrar', () => {
  it('registers a local channel and a remote one, each with its schema', async () => {
    const { api, registered } = recordingApi()
    const { handle, handleRemote } = createIpcRegistrar(api)

    handle('notes:rename', NoteId, ({ id }) => `renamed ${id}`)
    handleRemote('notes:get', NoteId, ({ id }) => `note ${id}`)

    expect(registered.map((r) => [r.spec.channel, r.remoteAccessible])).toEqual([
      ['notes:rename', false],
      ['notes:get', true],
    ])
    await expect(dispatchChannel(registered[1].spec, { id: 'a' })).resolves.toBe('note a')
  })
})

describe('createIpcRegistrar with a rejected payload', () => {
  it('answers a rejected payload with validationError by default', async () => {
    const { api, registered } = recordingApi()
    createIpcRegistrar(api).handle('notes:get', NoteId, () => 'never')

    await expect(dispatchChannel(registered[0].spec, { id: 7 })).resolves.toMatchObject({
      error: 'VALIDATION_ERROR',
      message: expect.any(String),
    })
  })

  it('answers a rejected payload with the invalid answer it is given', async () => {
    const { api, registered } = recordingApi()
    createIpcRegistrar(api, { invalid: { error: 'BAD' } }).handle(
      'notes:get',
      NoteId,
      () => 'never'
    )

    await expect(dispatchChannel(registered[0].spec, { id: 7 })).resolves.toEqual({
      error: 'BAD',
    })
  })
})

describe('createIpcRegistrar when a channel throws, and on cleanup', () => {
  it('answers a throwing channel with its onError answer', async () => {
    const { api, registered } = recordingApi()
    createIpcRegistrar(api, { onError: answerWithTheError }).handle('a', NoteId, throwDiskFull)

    await expect(dispatchChannel(registered[0].spec, { id: 'a' })).resolves.toEqual({
      error: 'Error: disk full',
    })
  })

  it('rejects with the error of a throwing channel that has no onError', async () => {
    const { api, registered } = recordingApi()
    createIpcRegistrar(api).handle('b', NoteId, throwDiskFull)

    await expect(dispatchChannel(registered[0].spec, { id: 'a' })).rejects.toThrow('disk full')
  })

  it('unregisters every channel on cleanup', () => {
    const { api, registered } = recordingApi()
    const { handle, handleRemote, cleanup } = createIpcRegistrar(api)
    handle('a', NoteId, () => null)
    handleRemote('b', NoteId, () => null)

    cleanup()

    expect(registered.map((r) => r.dispose.mock.calls.length)).toEqual([1, 1])
  })
})

describe('the Home contract', () => {
  it('gives every measure Home reads a distinct id, none named for an extension', () => {
    const ids = Object.values(HOME_MEASURES)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.join(' ')).not.toMatch(/foundry|git|github/i)
  })
})
