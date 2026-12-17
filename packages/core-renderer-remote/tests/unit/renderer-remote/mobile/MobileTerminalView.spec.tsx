import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import React from 'react'
import { useReconnect } from '../../../../src/hooks/useReconnect'

const mockGetWsTicket = vi.fn()
const mockResizeTerminal = vi.fn()

vi.mock('../../../../src/api/remote-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/api/remote-client')>()),
  getWsTicket: mockGetWsTicket,
  resizeTerminal: mockResizeTerminal,
}))

// Shared mutable terminal mock — lets tests inspect write/scrollToLine calls and mutate buffer
const mockTermBuffer = { baseY: 0, length: 100 }
let capturedOnDataHandler: ((data: string) => void) | null = null
const mockTerm = {
  open: vi.fn(),
  dispose: vi.fn(),
  loadAddon: vi.fn(),
  onResize: vi.fn(),
  onData: vi.fn((handler: (data: string) => void) => {
    capturedOnDataHandler = handler
  }),
  focus: vi.fn(),
  element: null,
  write: vi.fn((_data: unknown, cb?: () => void) => {
    cb?.()
  }),
  scrollToLine: vi.fn(),
  rows: 24,
  buffer: { active: mockTermBuffer },
}

// Mock xterm — it does not work in jsdom
vi.mock('@xterm/xterm', () => ({
  Terminal: vi.fn(function () {
    return mockTerm
  }),
}))

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: vi.fn(function () {
    return {
      fit: vi.fn(),
      activate: vi.fn(),
    }
  }),
}))

vi.mock('@xterm/addon-attach', () => ({
  AttachAddon: vi.fn(function () {
    return {
      activate: vi.fn(),
    }
  }),
}))

vi.mock('../../../../src/hooks/useReconnect', () => ({
  useReconnect: vi
    .fn()
    .mockReturnValue({ status: 'connected', retry: vi.fn(), onOpenWsFailed: vi.fn() }),
}))

vi.mock('../../../../src/components/MobileControlToolbar', () => ({
  MobileControlToolbar: ({ onKey }: { onKey: (seq: string) => void }) => (
    <div>
      <button onClick={() => onKey('\x03')}>ctrl-c</button>
    </div>
  ),
}))

// Capture message handlers attached to the WebSocket mock
let capturedMessageHandler: ((event: MessageEvent) => void) | null = null

// Mock WebSocket with static OPEN constant
const mockWs = {
  close: vi.fn(),
  readyState: 1, // OPEN
  send: vi.fn(),
  addEventListener: vi.fn((event: string, handler: (e: MessageEvent) => void) => {
    if (event === 'message') capturedMessageHandler = handler
  }),
}
const WsMockCtor = Object.assign(
  vi.fn(function () {
    return mockWs
  }),
  { OPEN: 1 }
)

beforeEach(() => {
  vi.stubGlobal('WebSocket', WsMockCtor)
  capturedMessageHandler = null
  capturedOnDataHandler = null
  mockTermBuffer.baseY = 76 // default: at bottom (76 + 24 >= 100)
  mockTermBuffer.length = 100
  mockGetWsTicket.mockResolvedValue('ticket-abc')
  mockResizeTerminal.mockResolvedValue(undefined)
  mockWs.close.mockReset()
  mockWs.readyState = 1
  vi.mocked(useReconnect).mockReturnValue({
    status: 'connected',
    retry: vi.fn(),
    onOpenWsFailed: vi.fn(),
  })
})

describe('MobileTerminalView', () => {
  it('calls onBack when back button is clicked', async () => {
    const user = userEvent.setup()
    const onBack = vi.fn()
    const { MobileTerminalView } = await import('../../../../src/components/MobileTerminalView')
    render(<MobileTerminalView sessionId="s1" title="tmp" onBack={onBack} />)
    await user.click(screen.getByRole('button', { name: /back/i }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('heads the view with its task and branch', async () => {
    const { MobileTerminalView } = await import('../../../../src/components/MobileTerminalView')
    render(
      <MobileTerminalView
        sessionId="s1"
        title="Fix flaky login test"
        branch="fix/login-flake"
        onBack={vi.fn()}
      />
    )
    const heading = screen.getByRole('heading', { name: 'Fix flaky login test' })
    expect(heading.textContent).toBe('Fix flaky login test')
    expect(screen.getByText('fix/login-flake').textContent).toBe('fix/login-flake')
  })
})

describe('MobileTerminalView — shows reconnecting banner when status is reconnecting', () => {
  it('shows reconnecting banner when status is reconnecting', async () => {
    vi.mocked(useReconnect).mockReturnValue({
      status: 'reconnecting',
      retry: vi.fn(),
      onOpenWsFailed: vi.fn(),
    })
    const { MobileTerminalView } = await import('../../../../src/components/MobileTerminalView')
    render(<MobileTerminalView sessionId="s1" title="tmp" onBack={vi.fn()} />)
    expect(screen.getByText(/reconnecting/i).textContent).toMatch(/reconnecting/i)
  })

  it('shows error state with retry button when status is disconnected', async () => {
    vi.mocked(useReconnect).mockReturnValue({
      status: 'disconnected',
      retry: vi.fn(),
      onOpenWsFailed: vi.fn(),
    })
    const { MobileTerminalView } = await import('../../../../src/components/MobileTerminalView')
    render(<MobileTerminalView sessionId="s1" title="tmp" onBack={vi.fn()} />)
    expect(screen.getByRole('button', { name: /retry/i }).textContent).toMatch(/retry/i)
  })
})

describe('MobileTerminalView — says why it was turned away', () => {
  it.each([
    ['full', /already has as many viewers as allowed/],
    ['removed', /disconnected this device/],
  ] as const)(
    'says why it was turned away when status is %s, and offers to retry',
    async (status, text) => {
      vi.mocked(useReconnect).mockReturnValue({ status, retry: vi.fn(), onOpenWsFailed: vi.fn() })
      const { MobileTerminalView } = await import('../../../../src/components/MobileTerminalView')
      render(<MobileTerminalView sessionId="s1" title="tmp" onBack={vi.fn()} />)
      expect(screen.getByRole('alert').textContent).toMatch(text)
      expect(screen.getByRole('button', { name: /retry/i }).textContent).toMatch(/retry/i)
    }
  )
})

describe('MobileTerminalView — sends key sequence to WebSocket when toolbar key is pressed', () => {
  it('sends key sequence to WebSocket when toolbar key is pressed', async () => {
    const user = userEvent.setup()
    const { MobileTerminalView } = await import('../../../../src/components/MobileTerminalView')
    render(<MobileTerminalView sessionId="s1" title="tmp" onBack={vi.fn()} />)
    // Flush microtasks so openWs async chain completes and wsRef.current is set
    await act(async () => {})
    await user.click(screen.getByRole('button', { name: 'ctrl-c' }))
    expect(mockWs.send).toHaveBeenCalledWith('\x03')
  })
})

describe('MobileTerminalView — opens no socket and starts reconnecting when no ticket can be had', () => {
  it('opens no socket and starts reconnecting when no ticket can be had', async () => {
    mockGetWsTicket.mockRejectedValue(new Error('network error'))
    const onOpenWsFailed = vi.fn()
    vi.mocked(useReconnect).mockReturnValue({
      status: 'connecting',
      retry: vi.fn(),
      onOpenWsFailed,
    })
    const { MobileTerminalView } = await import('../../../../src/components/MobileTerminalView')
    render(<MobileTerminalView sessionId="s1" title="tmp" onBack={vi.fn()} />)
    await act(async () => {})
    expect(WsMockCtor).not.toHaveBeenCalled()
    expect(onOpenWsFailed).toHaveBeenCalledTimes(1)
  })

  it('closes previous WebSocket when openWs is called a second time', async () => {
    const { MobileTerminalView } = await import('../../../../src/components/MobileTerminalView')
    const { rerender } = render(<MobileTerminalView sessionId="s1" title="tmp" onBack={vi.fn()} />)
    // Let first openWs complete so wsRef.current is set
    await act(async () => {})
    // Re-render with a different sessionId — triggers a new openWs call while prev socket exists
    rerender(<MobileTerminalView sessionId="s2" title="tmp" onBack={vi.fn()} />)
    await act(async () => {})
    expect(mockWs.close).toHaveBeenCalled()
  })
})

describe('MobileTerminalView — writes incoming message data to terminal when at bottom (no scrollToLine)', () => {
  it('writes incoming message data to terminal when at bottom (no scrollToLine)', async () => {
    mockTermBuffer.baseY = 76 // 76 + 24 >= 100 → at bottom
    mockGetWsTicket.mockResolvedValue('ticket-abc')
    const { MobileTerminalView } = await import('../../../../src/components/MobileTerminalView')
    render(<MobileTerminalView sessionId="s1" title="tmp" onBack={vi.fn()} />)
    await act(async () => {})
    expect(capturedMessageHandler).not.toBeNull()
    capturedMessageHandler!(new MessageEvent('message', { data: 'hello' }))
    expect(mockTerm.write).toHaveBeenCalledWith('hello', expect.any(Function))
    expect(mockTerm.scrollToLine).not.toHaveBeenCalled()
  })

  it('preserves scroll position when not at bottom (calls scrollToLine)', async () => {
    mockTermBuffer.baseY = 0 // 0 + 24 < 100 → not at bottom
    mockTermBuffer.length = 100
    mockGetWsTicket.mockResolvedValue('ticket-abc')
    const { MobileTerminalView } = await import('../../../../src/components/MobileTerminalView')
    render(<MobileTerminalView sessionId="s3" title="tmp" onBack={vi.fn()} />)
    await act(async () => {})
    expect(capturedMessageHandler).not.toBeNull()
    capturedMessageHandler!(new MessageEvent('message', { data: 'output' }))
    expect(mockTerm.write).toHaveBeenCalled()
    expect(mockTerm.scrollToLine).toHaveBeenCalledWith(0)
  })
})

describe('MobileTerminalView — forwards xterm onData keystrokes to WebSocket', () => {
  it('forwards xterm onData keystrokes to WebSocket', async () => {
    const { MobileTerminalView } = await import('../../../../src/components/MobileTerminalView')
    render(<MobileTerminalView sessionId="s1" title="tmp" onBack={vi.fn()} />)
    await act(async () => {})
    expect(capturedOnDataHandler).not.toBeNull()
    capturedOnDataHandler!('ls\r')
    expect(mockWs.send).toHaveBeenCalledWith('ls\r')
  })

  it('does not send keystroke when WebSocket readyState is not OPEN', async () => {
    const { MobileTerminalView } = await import('../../../../src/components/MobileTerminalView')
    render(<MobileTerminalView sessionId="s1" title="tmp" onBack={vi.fn()} />)
    await act(async () => {})
    expect(capturedOnDataHandler).not.toBeNull()
    mockWs.readyState = 0 // CONNECTING
    capturedOnDataHandler!('should not send')
    expect(mockWs.send).not.toHaveBeenCalled()
  })
})
