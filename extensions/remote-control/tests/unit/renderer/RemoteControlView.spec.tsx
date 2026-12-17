import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RemoteControlView } from '../../../src/components/RemoteControlView'

const qrValues = vi.hoisted(() => [] as string[])
vi.mock('qrcode.react', () => ({
  QRCodeSVG: ({ value }: { value: string }) => {
    qrValues.push(value)
    return <svg role="img" />
  },
}))

// The screen used to be a settings form and could answer none of the three
// questions people open it with: is it on, at what address, and who is
// connected. These assert that it now does.

const handlers = new Map<string, (data: unknown) => void>()
const invoke = vi.fn()
const record = vi.fn()

function emit(channel: string, data: unknown): void {
  act(() => {
    handlers.get(channel)?.(data)
  })
}

const SETTINGS = {
  enabled: false,
  port: 7681,
  hasPassword: true,
  maxSubscribers: 5,
}

beforeEach(() => {
  qrValues.length = 0
  handlers.clear()
  invoke.mockReset()
  record.mockClear()
  invoke.mockResolvedValue(SETTINGS)
  vi.stubGlobal('electronAPI', {
    extensionBridge: {
      on: (channel: string, handler: (data: unknown) => void) => {
        handlers.set(channel, handler)
        return () => handlers.delete(channel)
      },
      invoke,
    },
    usage: { record },
  })
})

const ON = {
  enabled: true,
  port: 7681,
  lanUrl: 'http://192.168.1.4:7681',
  publicUrl: 'https://tender-lynx-42.ngrok.app',
}

describe('RemoteControlView', remoteViewTests)

function remoteViewTests() {
  describe('status band', remoteViewBandTests)
  describe('reach', remoteViewReachTests)
  describe('what the address permits', remoteViewPermitTests)
  describe('refusing to start', remoteViewRefusalTests)
  remoteViewDeviceTests()
  remoteViewFailureTests()
  describe('a tunnel that failed', remoteViewTunnelTests)
  describe('the password', remoteViewPasswordTests)
  describe('configuration and control', remoteViewControlTests)
  describe('stored settings', remoteViewStoredSettingsTests)
  describe('usage', remoteViewUsageTests)
}

function remoteViewBandTests() {
  it('names the screen above the status band', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    expect(screen.getByRole('heading', { level: 1, name: 'Remote Control' })).toBeTruthy()
  })

  it('says it is off, and offers one control to turn it on', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    expect(screen.getByRole('button', { name: 'Turn on' })).toBeTruthy()
  })

  it('says it is starting while the server comes up', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    emit('remote:status', { enabled: true, port: 7681 })
    expect(screen.getByText('Starting…')).toBeTruthy()
  })

  it('shows the address and a way to stop once it is on', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    emit('remote:status', ON)
    expect(screen.getByText('On — reachable from any browser')).toBeTruthy()
    expect(screen.getByText('https://tender-lynx-42.ngrok.app')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Turn off' })).toBeTruthy()
  })
}

function remoteViewReachTests() {
  it('distinguishes local-only from public', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    emit('remote:status', {
      ...ON,
      publicUrl: null,
      ngrokError: 'ngrok requires an auth token — add yours in Settings',
    })
    expect(screen.getByText('On — reachable on this network')).toBeTruthy()
    expect(screen.getByText('http://192.168.1.4:7681')).toBeTruthy()
  })

  describe('the credential', () => {
    it('is never shown, and there is nothing to reveal or copy', async () => {
      render(<RemoteControlView />)
      await screen.findByText('Off')
      emit('remote:status', ON)
      expect(screen.queryByRole('button', { name: 'Show password' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Copy password' })).toBeNull()
    })
  })
}

function remoteViewPermitTests() {
  it('states in plain language what the address and password permit', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    emit('remote:status', ON)
    expect(
      screen.getByText('Anyone with this address and password can type into your terminals.')
    ).toBeTruthy()
  })

  it('renders a scannable code that carries the address and nothing else', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    emit('remote:status', ON)
    const address = ON.publicUrl
    expect(qrValues.length).toBeGreaterThan(0)
    expect(new Set(qrValues)).toEqual(new Set([address]))
  })
}

function remoteViewRefusalTests() {
  it('explains a refusal to start for want of a password', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    emit('remote:status', { enabled: false, error: 'PASSWORD_REQUIRED' })
    expect(screen.getByRole('alert').textContent).toContain('password')
  })
}

function remoteViewDeviceTests() {
  describe('connected devices', remoteViewDeviceListTests)
}

function remoteViewFailureTests() {
  describe('failure', () => {
    it('names a port clash and offers a way forward', async () => {
      render(<RemoteControlView />)
      await screen.findByText('Off')
      emit('remote:status', { error: 'PORT_IN_USE', port: 7681 })
      expect(screen.getByRole('alert')).toBeTruthy()
      expect(screen.getByText('Port 7681 is already in use.')).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
    })

    it('reports a dropped tunnel rather than continuing to show a dead address', async () => {
      render(<RemoteControlView />)
      await screen.findByText('Off')
      emit('remote:status', ON)
      emit('remote:tunnel-disconnected', {})
      expect(screen.getByText('The public address stopped working.')).toBeTruthy()
      expect(screen.queryByText('https://tender-lynx-42.ngrok.app')).toBeNull()
    })
  })
}

/** What the extension broadcasts once ngrok has crashed: the drop, then the local address. */
function dropTunnel(): void {
  emit('remote:status', ON)
  emit('remote:tunnel-disconnected', {})
  emit('remote:status', { ...ON, publicUrl: null, ngrokInstalled: true })
}

function remoteViewTunnelTests() {
  it('still says the public address stopped once the local address is broadcast', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    dropTunnel()
    expect(screen.getByText('The public address stopped working.')).toBeTruthy()
  })

  it('reconnects the tunnel alone, leaving the server and its viewers up', async () => {
    const user = userEvent.setup()
    render(<RemoteControlView />)
    await screen.findByText('Off')
    dropTunnel()
    await user.click(screen.getByRole('button', { name: 'Reconnect' }))
    expect(invoke).toHaveBeenCalledWith('remote:tunnel-reconnect', {})
    expect(invoke).not.toHaveBeenCalledWith('remote:toggle', expect.anything())
  })

  it('offers the same for a public address that could not be created', async () => {
    const user = userEvent.setup()
    render(<RemoteControlView />)
    await screen.findByText('Off')
    emit('remote:status', { ...ON, publicUrl: null, ngrokError: 'ERR_NGROK_8012: upstream down' })
    await user.click(screen.getByRole('button', { name: 'Reconnect' }))
    expect(invoke).toHaveBeenCalledWith('remote:tunnel-reconnect', {})
  })
}

function remoteViewStoredSettingsTests() {
  it('shows the viewer limit stored in Settings', async () => {
    invoke.mockResolvedValue({ ...SETTINGS, maxSubscribers: 13 })
    render(<RemoteControlView />)
    expect(await screen.findByText(/port 7681 · up to 13 viewers/)).toBeTruthy()
  })
}

function remoteViewPasswordTests() {
  it('keeps the password on the page, with Settings still closed', async () => {
    render(<RemoteControlView />)
    await screen.findByText(/A password is set/)
    expect(screen.getByRole('button', { name: /Settings/ }).getAttribute('aria-expanded')).toBe(
      'false'
    )
    expect(screen.getByPlaceholderText('New password')).toBeTruthy()
  })
}

function remoteViewControlTests() {
  it('keeps configuration out of the way until it is wanted', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    const toggle = screen.getByRole('button', { name: /Settings/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText(/port 7681 · up to 5 viewers/)).toBeTruthy()
  })

  it('counts against the viewer limit just saved in Settings', async () => {
    const user = userEvent.setup()
    render(<RemoteControlView />)
    await screen.findByText('Off')
    emit('remote:status', ON)
    await user.click(screen.getByRole('button', { name: /Settings/ }))
    const viewers = await screen.findByLabelText('Viewers per terminal')
    // Clearing the field snaps it to 1, so typing "2" after it reads 12.
    await user.clear(viewers)
    await user.type(viewers, '2')
    await user.tab()
    expect(invoke).toHaveBeenCalledWith('remote:update-max-subscribers', { maxSubscribers: 12 })
    expect(screen.getByText(/up to 12 viewers/)).toBeTruthy()
    expect(screen.getByText('0 of 12').textContent).toBe('0 of 12')
  })

  it('turns on through the bridge', async () => {
    const user = userEvent.setup()
    render(<RemoteControlView />)
    await screen.findByText('Off')
    await user.click(await screen.findByRole('button', { name: 'Turn on' }))
    expect(invoke).toHaveBeenCalledWith('remote:toggle', { enabled: true })
  })
}

function remoteViewUsageTests() {
  it('counts a start', async () => {
    invoke.mockImplementation(async (channel: string) =>
      channel === 'remote:toggle' ? { ok: true } : SETTINGS
    )
    const user = userEvent.setup()
    render(<RemoteControlView />)
    await user.click(await screen.findByRole('button', { name: 'Turn on' }))
    await waitFor(() => expect(record).toHaveBeenCalledWith('server-start'))
  })

  it('counts a start the server refused as failed', async () => {
    invoke.mockImplementation(async (channel: string) =>
      channel === 'remote:toggle' ? { error: 'PASSWORD_REQUIRED' } : SETTINGS
    )
    const user = userEvent.setup()
    render(<RemoteControlView />)
    await user.click(await screen.findByRole('button', { name: 'Turn on' }))
    await waitFor(() => expect(record).toHaveBeenCalledWith('server-start', { failed: true }))
  })
}

/** A phone watching a terminal whose session id must never reach the screen. */
const PHONE_ON_FIX_FLAKY_LOGIN = {
  id: 'a',
  label: 'iPhone',
  viewing: 'ses-7f3a',
  watching: { title: 'Fix flaky login test', branch: 'fix/flaky-login' },
}

function remoteViewDeviceListTests() {
  describe('listing', remoteViewDeviceListingTests)
  describe('what a device watches', remoteViewDeviceWatchingTests)
  describe('nothing connected', remoteViewNoDeviceTests)
}

function remoteViewDeviceListingTests() {
  it('lists what is connected', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    emit('remote:status', ON)
    emit('remote:devices', {
      devices: [{ ...PHONE_ON_FIX_FLAKY_LOGIN, connectedAt: Date.now() }],
    })
    expect(screen.getByText('iPhone')).toBeTruthy()
    expect(screen.getByText('Watching Fix flaky login test · fix/flaky-login')).toBeTruthy()
    expect(screen.queryByText(/ses-7f3a/)).toBeNull()
  })

  it('offers to disconnect one', async () => {
    const user = userEvent.setup()
    render(<RemoteControlView />)
    await screen.findByText('Off')
    emit('remote:status', ON)
    emit('remote:devices', {
      devices: [
        { id: 'a', label: 'iPad', viewing: 'ses-1', watching: null, connectedAt: Date.now() },
      ],
    })
    await user.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(invoke).toHaveBeenCalledWith('remote:disconnect-device', { id: 'a' })
  })
}

function remoteViewDeviceWatchingTests() {
  it('says so when a device watches no terminal', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    emit('remote:status', ON)
    emit('remote:devices', {
      devices: [
        {
          id: 'a',
          label: 'Chrome on Mac',
          viewing: 'Terminator in the browser',
          watching: null,
          connectedAt: Date.now(),
        },
      ],
    })
    expect(screen.getByText('Not watching a terminal')).toBeTruthy()
  })

  it('heads the screen with the terminal the phone watches', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    emit('remote:status', ON)
    emit('remote:devices', {
      devices: [{ ...PHONE_ON_FIX_FLAKY_LOGIN, connectedAt: Date.now() }],
    })
    expect(
      screen.getByRole('heading', { name: 'Your phone is watching Fix flaky login test.' })
    ).toBeTruthy()
  })
}

function remoteViewNoDeviceTests() {
  it('says what to do when nothing is connected yet', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    emit('remote:status', ON)
    expect(screen.getByText(/Scan the code to add this phone/)).toBeTruthy()
  })

  it('heads the screen with no phone connected', async () => {
    render(<RemoteControlView />)
    await screen.findByText('Off')
    emit('remote:status', ON)
    expect(screen.getByRole('heading', { name: 'No phone is connected.' })).toBeTruthy()
  })
}
