import React, { useCallback, useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Button, RelativeTime } from '@terminator/extension-ui'
import {
  ChevronDown,
  ChevronRight,
  Loader,
  Smartphone,
  TriangleAlert,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { OFF, reduceStatus, tunnelDropped, type RemoteStatus } from '../state/status'
import type { ConnectedDevice } from '../server/connected-devices'
import { RemoteControlSettings } from './RemoteControlSettings'
import { PasswordField } from './PasswordField'
import './remote-control-view.css'
import { recordUsage } from '@terminator/extension-sdk/renderer'

type StatusUpdate = React.Dispatch<React.SetStateAction<RemoteStatus>>

interface StoredSettings {
  enabled?: boolean
  port?: number
  maxSubscribers?: number
  hasPassword?: boolean
  lanUrl?: string
  publicUrl?: string | null
}

/**
 * What Remote Control is doing, and how to reach it.
 *
 * This screen used to be a settings form: an enable checkbox, a port, a viewer
 * cap and a credential field. It could not say whether the server was running,
 * at what address, who was connected, or how to stop it — every question a
 * person opens this tab to ask. Configuration is still here, at the bottom,
 * collapsed until wanted.
 */
export function RemoteControlView(): React.JSX.Element {
  const [status, setStatus] = useState<RemoteStatus>(OFF)
  const [devices, setDevices] = useState<ConnectedDevice[]>([])
  const [maxViewers, setMaxViewers] = useState(5)
  const [hasPassword, setHasPassword] = useState(false)

  useEffect(() => {
    const unsubscribe = subscribeToRemote(setStatus, setDevices)
    loadStoredSettings({ setStatus, setMaxViewers, setHasPassword })
    return unsubscribe
  }, [])

  const disconnect = useCallback(async (id: string) => {
    await window.electronAPI.extensionBridge.invoke('remote:disconnect-device', { id })
  }, [])

  return (
    <div className="rc">
      <header className="rc-bar">
        <h1 className="rc-bar__title">Remote Control</h1>
      </header>
      <div className="rc-body">
        <StatusBand status={status} devices={devices} setStatus={setStatus} />
        {status.kind === 'on' && (
          <ConnectedDevices devices={devices} maxViewers={maxViewers} onDisconnect={disconnect} />
        )}
        <PasswordField hasPassword={hasPassword} onChanged={() => setHasPassword(true)} />
        <SettingsSection status={status} maxViewers={maxViewers} onViewersSaved={setMaxViewers} />
      </div>
    </div>
  )
}

/** Follow the server's status, tunnel and device broadcasts; returns the unsubscribe. */
function subscribeToRemote(
  setStatus: StatusUpdate,
  setDevices: (devices: ConnectedDevice[]) => void
): () => void {
  const bridge = window.electronAPI.extensionBridge
  const offStatus = bridge.on('remote:status', (data) => {
    setStatus((previous) => reduceStatus(previous, data as Parameters<typeof reduceStatus>[1]))
  })
  const offDropped = bridge.on('remote:tunnel-disconnected', () => {
    setStatus(tunnelDropped)
  })
  const offDevices = bridge.on('remote:devices', (data) => {
    setDevices((data as { devices?: ConnectedDevice[] })?.devices ?? [])
  })
  return () => {
    offStatus()
    offDropped()
    offDevices()
  }
}

interface StoredSettingsSetters {
  setStatus: StatusUpdate
  setMaxViewers: (max: number) => void
  setHasPassword: (set: boolean) => void
}

function loadStoredSettings(setters: StoredSettingsSetters): void {
  const { setStatus, setMaxViewers, setHasPassword } = setters
  void window.electronAPI.extensionBridge.invoke('remote:get-settings', {}).then((res) => {
    const s = res as StoredSettings | null
    if (!s) return
    setMaxViewers(s.maxSubscribers ?? 5)
    setHasPassword(s.hasPassword === true)
    setStatus((previous) =>
      reduceStatus(previous, {
        enabled: s.enabled,
        port: s.port,
        lanUrl: s.lanUrl,
        publicUrl: s.publicUrl,
      })
    )
  })
}

// ── The band that answers "is it on, and where" ─────────────────────────────

interface BandProps {
  busy: boolean
  onToggle: (next: boolean) => void
}

interface StatusBandProps {
  status: RemoteStatus
  devices: ConnectedDevice[]
  setStatus: StatusUpdate
}

function StatusBand(props: StatusBandProps): React.JSX.Element {
  const { status, devices, setStatus } = props
  const [busy, setBusy] = useState(false)

  const onToggle = useCallback(
    async (next: boolean) => {
      setBusy(true)
      if (next) setStatus((p) => (p.kind === 'off' ? { kind: 'starting', port: 7681 } : p))
      try {
        const result = await window.electronAPI.extensionBridge.invoke('remote:toggle', {
          enabled: next,
        })
        if (next) {
          const refused = !!(result as { error?: string } | null)?.error
          recordUsage('server-start', refused ? { failed: true } : undefined)
        }
      } finally {
        setBusy(false)
      }
    },
    [setStatus]
  )

  if (status.kind === 'off') return <OffBand busy={busy} onToggle={onToggle} />
  if (status.kind === 'starting')
    return <StartingBand port={status.port} busy={busy} onToggle={onToggle} />
  if (status.kind === 'failed')
    return <FailedBand status={status} busy={busy} onToggle={onToggle} />
  return <OnBand status={status} devices={devices} busy={busy} onToggle={onToggle} />
}

function OffBand({ busy, onToggle }: BandProps): React.JSX.Element {
  return (
    <section className="rc-band" data-state="off">
      <div className="rc-band__head">
        <WifiOff aria-hidden="true" className="rc-band__glyph" />
        <div className="rc-band__headline">
          <h2 className="rc-band__title">Off</h2>
          <p className="rc-band__sub">Your terminals are not reachable from any browser.</p>
        </div>
        <Button variant="primary" disabled={busy} onClick={() => onToggle(true)}>
          Turn on
        </Button>
      </div>
    </section>
  )
}

function StartingBand(props: BandProps & { port: number }): React.JSX.Element {
  const { port, busy, onToggle } = props
  return (
    <section className="rc-band" data-state="starting">
      <div className="rc-band__head">
        <Loader aria-hidden="true" className="rc-band__glyph rc-band__glyph--spin" />
        <div className="rc-band__headline">
          <h2 className="rc-band__title">Starting…</h2>
          <p className="rc-band__sub">Opening port {port} and creating an address.</p>
        </div>
        <Button disabled={busy} onClick={() => onToggle(false)}>
          Cancel
        </Button>
      </div>
    </section>
  )
}

type FailedStatus = Extract<RemoteStatus, { kind: 'failed' }>
type OnStatus = Extract<RemoteStatus, { kind: 'on' }>

function FailedBand(props: BandProps & { status: FailedStatus }): React.JSX.Element {
  const { failure } = props.status
  return (
    <section className="rc-band" data-state="failed" role="alert">
      <div className="rc-band__head">
        <TriangleAlert aria-hidden="true" className="rc-band__glyph" />
        <div className="rc-band__headline">
          <h2 className="rc-band__title">{failure.message}</h2>
          {failure.resolution !== null && <p className="rc-band__sub">{failure.resolution}</p>}
        </div>
        {failure.reason.startsWith('tunnel-') ? (
          <ReconnectButton />
        ) : (
          <Button variant="primary" disabled={props.busy} onClick={() => props.onToggle(true)}>
            Try again
          </Button>
        )}
      </div>
    </section>
  )
}

/** Only the public address failed: the server still listens and devices on this network stay
 *  connected. Reconnecting the tunnel keeps them; turning the server off and on would not. */
function ReconnectButton(): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const reconnect = async () => {
    setBusy(true)
    try {
      await window.electronAPI.extensionBridge.invoke('remote:tunnel-reconnect', {})
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button variant="primary" disabled={busy} onClick={reconnect}>
      Reconnect
    </Button>
  )
}

/** The headline once it is on: what the phone watches, in a sentence. */
function connectedHeadline(devices: ConnectedDevice[]): string {
  if (devices.length === 0) return 'No phone is connected.'
  if (devices.length > 1) return `${devices.length} devices are connected.`
  const { watching } = devices[0]
  return watching ? `Your phone is watching ${watching.title}.` : 'Your phone is connected.'
}

function ReachLine({ reach }: { reach: OnStatus['reach'] }): React.JSX.Element {
  return (
    <p className="rc-band__eyebrow">
      <Wifi aria-hidden="true" className="rc-band__glyph" />
      <span>
        {reach === 'public' ? 'On — reachable from any browser' : 'On — reachable on this network'}
      </span>
    </p>
  )
}

function OnBand(
  props: BandProps & { status: OnStatus; devices: ConnectedDevice[] }
): React.JSX.Element {
  const { status, devices, busy, onToggle } = props
  return (
    <section className="rc-band" data-state="on">
      <div className="rc-band__head">
        <div className="rc-band__headline">
          <ReachLine reach={status.reach} />
          <h2 className="rc-band__title">{connectedHeadline(devices)}</h2>
          <p className="rc-band__sub">
            Scan the code with your phone, then type the password. The code carries the address
            only, never the password.
          </p>
        </div>
        <div className="rc-band__side">
          <ConnectCode url={status.publicUrl ?? status.localUrl} />
          <Button variant="danger" disabled={busy} onClick={() => onToggle(false)}>
            Turn off
          </Button>
        </div>
      </div>
      <AddressRows status={status} />
    </section>
  )
}

/** Where a phone can reach the server, one hairline row per address. */
function AddressRows({ status }: { status: OnStatus }): React.JSX.Element {
  return (
    <div className="rc-reach">
      <dl className="rc-rows">
        <AddressRow label="This network" address={status.localUrl} />
        <AddressRow
          label="Public tunnel"
          address={status.publicUrl}
          absent="Off. Add an account token in Settings."
        />
      </dl>
      <p className="rc-consequence">
        Anyone with this address and password can type into your terminals.
      </p>
    </div>
  )
}

interface AddressRowProps {
  label: string
  address: string | null
  absent?: string
}

function AddressRow({ label, address, absent }: AddressRowProps): React.JSX.Element {
  return (
    <div className="rc-row">
      <dt className="rc-row__label">{label}</dt>
      <dd className="rc-row__value">
        {address === null ? (
          <span className="rc-row__absent">{absent}</span>
        ) : (
          <code className="rc-address__url">{address}</code>
        )}
      </dd>
      {address !== null && (
        <CopyButton value={address} label={`Copy ${label.toLowerCase()} address`} />
      )}
    </div>
  )
}

// ── The scannable form ──────────────────────────────────────────────────────

// Theme tokens, so the code inverts correctly in light mode rather than
// being a white tile punched into a dark panel.
const QR_THEME_COLORS = { bgColor: 'var(--tm-bg-elevated)', fgColor: 'var(--tm-text-primary)' }

/**
 * Encodes the address only. The password is never in the code: the phone opens
 * the login page and the person types it, so a photo of the screen is not a key.
 */
function ConnectCode({ url }: { url: string }): React.JSX.Element {
  return (
    <div className="rc-code">
      <QRCodeSVG
        value={url}
        size={152}
        {...QR_THEME_COLORS}
        title="Scan to connect this device"
        marginSize={2}
      />
      <span className="rc-code__caption">Scan to connect</span>
    </div>
  )
}

// ── Who is connected ────────────────────────────────────────────────────────

interface ConnectedDevicesProps {
  devices: ConnectedDevice[]
  maxViewers: number
  onDisconnect: (id: string) => void
}

interface DeviceRowProps {
  device: ConnectedDevice
  onDisconnect: (id: string) => void
}

function ConnectedDevices(props: ConnectedDevicesProps): React.JSX.Element {
  const { devices, maxViewers, onDisconnect } = props
  return (
    <section className="rc-devices">
      <div className="rc-devices__head">
        <h3 className="rc-devices__title">Connected now</h3>
        <span className="rc-count">
          {devices.length} of {maxViewers}
        </span>
      </div>
      {devices.length === 0 ? (
        <NoDeviceExample />
      ) : (
        <ul className="rc-devices__list">
          {devices.map((device) => (
            <DeviceRow key={device.id} device={device} onDisconnect={onDisconnect} />
          ))}
        </ul>
      )}
    </section>
  )
}

/** A greyed example of the row a phone gets, above the one thing to do. */
function NoDeviceExample(): React.JSX.Element {
  return (
    <div className="rc-devices__none">
      <div className="rc-device rc-device--example" aria-hidden="true">
        <Smartphone className="rc-device__glyph" />
        <div className="rc-device__text">
          <span className="rc-device__label">iPhone</span>
          <span className="rc-device__meta">Watching Fix flaky login test · since 09:41</span>
        </div>
      </div>
      <p className="rc-devices__hint">Nothing connected. Scan the code to add this phone.</p>
    </div>
  )
}

function DeviceRow(props: DeviceRowProps): React.JSX.Element {
  const { device, onDisconnect } = props
  return (
    <li className="rc-device">
      <Smartphone aria-hidden="true" className="rc-device__glyph" />
      <div className="rc-device__text">
        <span className="rc-device__label">{device.label}</span>
        <span className="rc-device__meta">
          <span className="rc-device__viewing">{watchingLine(device)}</span>
          <span className="rc-device__since">
            since <RelativeTime value={device.connectedAt} />
          </span>
        </span>
      </div>
      <Button variant="ghost" size="sm" onClick={() => onDisconnect(device.id)}>
        Disconnect
      </Button>
    </li>
  )
}

function watchingLine({ watching }: ConnectedDevice): string {
  if (!watching) return 'Not watching a terminal'
  const where = watching.branch === null ? '' : ` · ${watching.branch}`
  return `Watching ${watching.title}${where}`
}

// ── Configuration, demoted ──────────────────────────────────────────────────

interface SettingsSectionProps {
  status: RemoteStatus
  maxViewers: number
  onViewersSaved: (max: number) => void
}

function SettingsSection(props: SettingsSectionProps): React.JSX.Element {
  const { status, maxViewers, onViewersSaved } = props
  const [open, setOpen] = useState(false)
  const port = status.kind === 'off' ? 7681 : status.port
  return (
    <section className="rc-settings">
      <SettingsToggle open={open} onToggle={() => setOpen((v) => !v)}>
        port {port} · up to {maxViewers} viewers
      </SettingsToggle>
      {open && (
        <div className="rc-settings__body">
          <RemoteControlSettings onViewersSaved={onViewersSaved} />
        </div>
      )}
    </section>
  )
}

interface SettingsToggleProps {
  open: boolean
  onToggle: () => void
  /** The one-line summary of the current settings. */
  children: React.ReactNode
}

function SettingsToggle({ open, onToggle, children }: SettingsToggleProps): React.JSX.Element {
  const Caret = open ? ChevronDown : ChevronRight
  return (
    <button type="button" className="rc-settings__toggle" aria-expanded={open} onClick={onToggle}>
      <Caret aria-hidden="true" className="rc-settings__caret" />
      <span>Settings</span>
      <span className="rc-settings__summary">{children}</span>
    </button>
  )
}

// ── Small pieces ────────────────────────────────────────────────────────────

function CopyButton({ value, label }: { value: string; label: string }): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={label}
      onClick={() => {
        void navigator.clipboard?.writeText(value)
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </Button>
  )
}
