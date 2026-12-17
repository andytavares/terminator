import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import {
  invoke,
  mountExtension,
  openInBrowser,
  recordUsage,
  useTopBarTabs,
} from '@terminator/extension-sdk/renderer'
import type { ElectronAPI } from '../types/renderer'

describe('invoke', () => {
  const bridgeInvoke = vi.fn()

  beforeEach(() => {
    bridgeInvoke.mockReset().mockResolvedValue({ ok: true })
    // Only the bridge's invoke, with its real type; the rest of the API is absent.
    const extensionBridge: Partial<ElectronAPI['extensionBridge']> = { invoke: bridgeInvoke }
    vi.stubGlobal('electronAPI', { extensionBridge })
  })

  it('sends the payload to the channel and resolves with the reply', async () => {
    await expect(invoke('notes:get', { id: 'a' })).resolves.toEqual({ ok: true })
    expect(bridgeInvoke).toHaveBeenCalledWith('notes:get', { id: 'a' })
  })

  it('sends an empty object when the call has no payload', async () => {
    await invoke('notes:list')
    expect(bridgeInvoke).toHaveBeenCalledWith('notes:list', {})
  })
})

describe('mountExtension', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('renders the view into #app', async () => {
    document.body.innerHTML = '<div id="app"></div>'
    await act(async () => mountExtension(<p>hello</p>))
    expect(document.getElementById('app')?.textContent).toBe('hello')
  })

  it('refuses a page without #app', () => {
    expect(() => mountExtension(<p>hello</p>)).toThrow('No #app element')
  })
})

describe('openInBrowser', () => {
  function shellOpening(openExternal: ElectronAPI['shell']['openExternal']): void {
    const shell: Partial<ElectronAPI['shell']> = { openExternal }
    vi.stubGlobal('electronAPI', { shell })
  }

  it("hands the address to the person's browser", async () => {
    const opened = vi.fn().mockResolvedValue(undefined)
    shellOpening(opened)

    await openInBrowser('https://example.com/pull/7')

    expect(opened).toHaveBeenCalledWith('https://example.com/pull/7')
  })

  it('resolves without throwing when the address cannot be opened', async () => {
    shellOpening(() => Promise.reject(new Error('no browser')))

    await expect(openInBrowser('https://example.com')).resolves.toBeUndefined()
  })
})

describe('recordUsage', () => {
  it("hands the id and its outcome to the view's usage API", () => {
    const record = vi.fn()
    const usage: ElectronAPI['usage'] = { record }
    vi.stubGlobal('electronAPI', { usage })

    recordUsage('export')
    recordUsage('export', { failed: true })

    expect(record.mock.calls).toEqual([['export'], ['export', { failed: true }]])
  })
})

describe('recordUsage in a window of its own', () => {
  it('does not throw where the view API has no usage API', () => {
    vi.stubGlobal('electronAPI', {})

    expect(() => recordUsage('review-comment')).not.toThrow()
  })
})

const TABS = [
  { id: 'forge', label: 'Forge', count: 2 },
  { id: 'ledger', label: 'Ledger' },
]

function SectionView({ onSelect }: { onSelect: (tab: string) => void }) {
  const inTopBar = useTopBarTabs({
    label: 'Foundry surfaces',
    tabs: TABS,
    current: 'forge',
    onSelect,
  })
  return <p>{inTopBar ? 'in the top bar' : 'own row'}</p>
}

function fromWindow(source: unknown, data: unknown): void {
  act(() => {
    const event = new MessageEvent('message', { data })
    Object.defineProperty(event, 'source', { value: source })
    window.dispatchEvent(event)
  })
}

describe('useTopBarTabs in a frame', () => {
  const parent = { postMessage: vi.fn() }
  const onSelect = vi.fn()

  beforeEach(async () => {
    parent.postMessage.mockReset()
    onSelect.mockReset()
    vi.stubGlobal('parent', parent)
    document.body.innerHTML = '<div id="app"></div>'
    await act(async () => mountExtension(<SectionView onSelect={onSelect} />))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  it('declares its tabs to the app and keeps its own row until the app shows them', () => {
    expect(parent.postMessage).toHaveBeenCalledWith(
      { type: 'terminator:frame-tabs', label: 'Foundry surfaces', tabs: TABS, current: 'forge' },
      '*'
    )
    expect(document.body.textContent).toBe('own row')
    fromWindow(parent, { type: 'terminator:tabs-shown' })
    expect(document.body.textContent).toBe('in the top bar')
  })

  it('selects the tab the app sends, and only from the app', () => {
    fromWindow(window, { type: 'terminator:select-tab', tab: 'ledger' })
    expect(onSelect).not.toHaveBeenCalled()
    fromWindow(parent, { type: 'terminator:select-tab', tab: 'ledger' })
    expect(onSelect).toHaveBeenCalledWith('ledger')
  })
})

describe('useTopBarTabs in a window of its own', () => {
  it('declares nothing and keeps its own row', async () => {
    const post = vi.spyOn(window, 'postMessage')
    document.body.innerHTML = '<div id="app"></div>'
    await act(async () => mountExtension(<SectionView onSelect={vi.fn()} />))
    expect(post).not.toHaveBeenCalled()
    expect(document.body.textContent).toBe('own row')
    document.body.innerHTML = ''
  })
})
