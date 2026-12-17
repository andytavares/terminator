import { Terminal, type ITheme } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import '@xterm/xterm/css/xterm.css'
import { previewWindow } from '../../terminal/preview-window'
import { subscribeToSessionOutput } from '../../terminal/output-router'
import { webglContexts } from '../../terminal/webgl-contexts'
import { useSettingsStore } from '../../stores/settings.store'
import {
  hyperlinkHandler,
  registerLinkProviders as registerTerminalLinkProviders,
} from '../../terminal/terminal-links'
import { isQuickActionsLeader } from '../../../../core-shared/src/quick-actions-leader'

const IDLE_DEBOUNCE_MS = 1500

/** Each xterm theme colour and the --tm-term-* token it comes from. */
const TERMINAL_TOKENS = {
  background: 'bg',
  foreground: 'fg',
  cursor: 'cursor',
  cursorAccent: 'bg',
  selectionBackground: 'selection',
  black: 'black',
  red: 'red',
  green: 'green',
  yellow: 'yellow',
  blue: 'blue',
  magenta: 'magenta',
  cyan: 'cyan',
  white: 'white',
  brightBlack: 'bright-black',
  brightRed: 'bright-red',
  brightGreen: 'bright-green',
  brightYellow: 'bright-yellow',
  brightBlue: 'bright-blue',
  brightMagenta: 'bright-magenta',
  brightCyan: 'bright-cyan',
  brightWhite: 'bright-white',
} as const

// xterm 6 draws its own scrollbar, so the slider colours live in the theme, not CSS.
// The terminal is dark in both themes, so the sliders are light on it.
const SCROLLBAR_SLIDERS = {
  scrollbarSliderBackground: 'rgba(255, 255, 255, 0.18)',
  scrollbarSliderHoverBackground: 'rgba(255, 255, 255, 0.28)',
  scrollbarSliderActiveBackground: 'rgba(255, 255, 255, 0.4)',
}

const designToken = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/** The terminal's palette from the tokens. It is the same dark palette in both themes (ADR 174). */
function terminalTheme(): ITheme {
  const colours = Object.entries(TERMINAL_TOKENS).map(([key, token]) => [
    key,
    designToken(`--tm-term-${token}`),
  ])
  return { ...Object.fromEntries(colours), ...SCROLLBAR_SLIDERS }
}

/** The font the user chose for terminals, else the bundled mono face. */
function terminalFont(): string {
  const chosen = useSettingsStore.getState().globalSettings?.terminal.fontFamily
  return chosen || designToken('--tm-font-mono')
}

/** Sets the terminal's font now and each time the user changes it; returns the unsubscribe. */
function followFont(terminal: Terminal, refit: () => void): () => void {
  terminal.options.fontFamily = terminalFont()
  return useSettingsStore.subscribe((now, before) => {
    if (now.globalSettings?.terminal.fontFamily === before.globalSettings?.terminal.fontFamily)
      return
    terminal.options.fontFamily = terminalFont()
    refit()
  })
}

function isLeader(e: KeyboardEvent): boolean {
  const press = {
    key: e.key,
    meta: e.metaKey,
    control: e.ctrlKey,
    shift: e.shiftKey,
    alt: e.altKey,
  }
  return isQuickActionsLeader(press, navigator.platform.startsWith('Mac'))
}

function createTerminal(scrollbackLimit: number, theme: ITheme): Terminal {
  return new Terminal({
    scrollback: scrollbackLimit,
    fontSize: 13,
    lineHeight: 1.2,
    theme,
    cursorBlink: true,
    linkHandler: hyperlinkHandler,
  })
}

/** The theme on the terminal and on the element around it: xterm paints its cells, and the padding
 * between them and the pane's edge shows that element. */
function paintTheme(terminal: Terminal, surround: HTMLElement): void {
  const theme = terminalTheme()
  terminal.options.theme = theme
  surround.style.backgroundColor = theme.background ?? ''
}

/** False for a key the terminal must not handle itself. */
function handleCustomKey(terminal: Terminal, e: KeyboardEvent): boolean {
  // The quick-actions leader belongs to the app. Off macOS it is Ctrl+P, which
  // xterm would send to the shell as ^P and stop from reaching the app's listener.
  if (isLeader(e)) return false
  // Cmd+Enter / Shift+Enter send a literal newline: paste() brackets it when the program asked
  // (claude CLI), so it is not executed. Shift+Enter is always taken, so a program that handles it
  // itself (IPython) never sees the raw key.
  if ((e.metaKey || e.shiftKey) && e.key === 'Enter' && e.type === 'keydown') {
    // Must call preventDefault() ourselves — xterm does NOT call it when the custom
    // handler returns false. Without this, the browser fires a subsequent `input` event
    // on xterm's textarea, which xterm forwards to the PTY as \r (submitting the line).
    e.preventDefault()
    terminal.paste('\n')
    return false
  }
  return true
}

/**
 * The terminal's size as xterm drew it, before a preview scales it; null until xterm has drawn.
 * Measured, not derived from the font: the face's metrics set the row height, not 13 × 1.2.
 */
function naturalSize(element: HTMLElement, rows: number) {
  const screen = element.querySelector<HTMLElement>('.xterm-screen')
  if (!screen?.offsetHeight) return null
  return {
    lineHeight: screen.offsetHeight / rows,
    naturalW: screen.offsetWidth + 12,
    naturalH: screen.offsetHeight + 8,
  }
}

/**
 * Activity callbacks wired by the session controller. TerminalInstance is a
 * pure view object: it emits these events and never touches a store.
 */
export interface TerminalInstanceHooks {
  onBell?: () => void
  onBusy?: () => void
  onInput?: (data: string) => void
  onIdle?: () => void
  onDispose?: () => void
}

export class TerminalInstance {
  terminal: Terminal
  private hooks?: TerminalInstanceHooks
  private fitAddon: FitAddon
  private webglAddon: WebglAddon | null = null
  private outputUnsubscribe: (() => void) | null = null
  private resizeObserver: ResizeObserver | null = null
  private stopLinkTracking: (() => void) | null = null
  private stopFontTracking: () => void
  private openedIn: Document | null = null
  private sessionId: string
  private busyTimer: ReturnType<typeof setTimeout> | null = null

  // The root element xterm renders into — created on first mount(), moved between containers.
  readonly element: HTMLDivElement

  constructor(sessionId: string, scrollbackLimit: number, hooks?: TerminalInstanceHooks) {
    this.sessionId = sessionId
    this.hooks = hooks
    this.terminal = createTerminal(scrollbackLimit, terminalTheme())
    this.fitAddon = new FitAddon()
    this.terminal.loadAddon(this.fitAddon)
    this.element = document.createElement('div')
    this.element.className = 'terminal-surround'
    this.element.style.cssText = 'width:100%;height:100%;position:relative;'
    paintTheme(this.terminal, this.element)
    this.stopFontTracking = followFont(this.terminal, () => this.fitAddon.fit())

    this.terminal.attachCustomKeyEventHandler((e) => handleCustomKey(this.terminal, e))
    this.wireToPty(sessionId)
    this.stopLinkTracking = registerTerminalLinkProviders(this.terminal, this.element)
    this.outputUnsubscribe = this.subscribeToOutput(sessionId)

    // Subscribed first, then attached: what the process printed before this terminal was on screen
    // was held and arrives now. Without it a terminal the app opened (a supervised agent) would
    // miss its launch command and all output up to the moment it appeared.
    void window.electronAPI.terminal.attach(sessionId)
  }

  /** Keystrokes and size go to the PTY; the bell goes to whoever asked to hear it. */
  private wireToPty(sessionId: string): void {
    this.terminal.onData((data) => {
      window.electronAPI.terminal.input(sessionId, data)
      this.hooks?.onInput?.(data)
    })

    this.terminal.onResize(({ cols, rows }) => {
      window.electronAPI.terminal.resize(sessionId, cols, rows)
    })

    if (this.hooks?.onBell) {
      this.terminal.onBell(this.hooks.onBell)
    }
  }

  /** Writes the session's output, reporting busy on each chunk and idle once it stops. */
  private subscribeToOutput(sessionId: string): () => void {
    return subscribeToSessionOutput(sessionId, (data, written) => {
      this.terminal.write(data, written)
      this.hooks?.onBusy?.()
      if (this.busyTimer !== null) clearTimeout(this.busyTimer)
      this.busyTimer = setTimeout(() => {
        this.busyTimer = null
        this.hooks?.onIdle?.()
      }, IDLE_DEBOUNCE_MS)
    })
  }

  // A visible terminal draws on the GPU. Without a context to spare, or when the
  // GPU refuses one, it keeps xterm's DOM renderer.
  private enableWebgl(): void {
    if (this.webglAddon || !webglContexts.acquire(this.sessionId)) return
    try {
      const addon = new WebglAddon()
      addon.onContextLoss(() => this.disableWebgl())
      this.terminal.loadAddon(addon)
      this.webglAddon = addon
    } catch {
      webglContexts.releaseContext(this.sessionId)
    }
  }

  private disableWebgl(): void {
    this.webglAddon?.dispose()
    this.webglAddon = null
    webglContexts.releaseContext(this.sessionId)
  }

  // Call once after the element is in a visible, sized container.
  mount(container: HTMLElement): void {
    const { ownerDocument } = container
    // A GPU context belongs to the window it was made in; xterm adopts the new window on a repeat open().
    if (this.openedIn && this.openedIn !== ownerDocument) this.disableWebgl()
    container.appendChild(this.element)
    if (this.openedIn !== ownerDocument) {
      this.terminal.open(this.element)
      this.openedIn = ownerDocument
    }
    this.enableWebgl()
    if (!this.webglAddon) this.measureGlyphsWhereVisible()
    this.fitAddon.fit()
    this.terminal.focus()
    // Detaching/reattaching the element on tab switch (ADR-004) resets the
    // scrollable viewport to the top, so re-pin to the latest output once the
    // reattached element has laid out. While a tab is visible xterm follows
    // output natively (and honours the user scrolling up) — we only re-establish
    // "following" when the tab becomes visible again.
    // Moving the element between containers on tab switch (ADR-004) resets the
    // DOM viewport's scrollTop to 0 while xterm's internal scroll position is
    // unchanged — they desync, and scrollToBottom() is a no-op because xterm
    // already believes it is at the bottom. Nudge the scroll position by one line
    // (which forces xterm to re-sync the DOM viewport) and then pin to the bottom.
    // While a tab is visible xterm follows output natively and honours the user
    // scrolling up; we only re-establish "following" when the tab reappears.
    // The container's window, not the main one: a hidden main window throttles its frames and observers.
    const view = ownerDocument.defaultView
    const scheduleFrame = view?.requestAnimationFrame.bind(view) ?? requestAnimationFrame
    const ObserverOfWindow = view?.ResizeObserver ?? ResizeObserver
    scheduleFrame(() => {
      this.terminal.scrollLines(-1)
      this.terminal.scrollToBottom()
    })
    this.resizeObserver?.disconnect()
    this.resizeObserver = new ObserverOfWindow(() => this.fitAddon.fit())
    this.resizeObserver.observe(container)
  }

  // Mount the live xterm element into a preview container (e.g. an Overview tile).
  // Scales the element to fit the container without sending a PTY resize event.
  // Returns a cleanup function that restores the element and removes it from the container.
  /** The rows currently on screen, top to bottom, each trimmed on the right. */
  readVisibleRows(): string[] {
    const { buffer, rows } = this.terminal
    const top = buffer.active.viewportY
    return Array.from(
      { length: rows },
      (_, i) => buffer.active.getLine(top + i)?.translateToString(true) ?? ''
    )
  }

  /** Every row in the buffer, scrollback included, each trimmed on the right, with no empty rows at the end. */
  readAllRows(): string[] {
    const buffer = this.terminal.buffer.active
    const rows = Array.from(
      { length: buffer.length },
      (_, i) => buffer.getLine(i)?.translateToString(true) ?? ''
    )
    while (rows.length > 0 && rows[rows.length - 1] === '') rows.pop()
    return rows
  }

  /** The cursor's row on screen, 0 at the top. */
  cursorRow(): number {
    return this.terminal.buffer.active.cursorY
  }

  mountPreview(container: HTMLElement): (() => void) | null {
    if (!this.openedIn) return null
    const { cols, rows } = this.terminal
    if (!cols || !rows) return null

    const place = (): void => this.placeInPreview(container, rows)

    // A tile is a scaled thumbnail of a live terminal; it never takes a GPU context.
    this.disableWebgl()
    this.styleAsPreview()
    container.appendChild(this.element)
    this.measureGlyphsWhereVisible()
    place()
    // The cursor moves as output arrives, and a tile or row changes size; the window follows both.
    const following = this.terminal.onRender(place)
    const resizing = new ResizeObserver(place)
    resizing.observe(container)

    return () => {
      following.dispose()
      resizing.disconnect()
      this.restoreFromPreview()
    }
  }

  /** Scales the screen to the box's width and moves the window to the cursor's row. */
  private placeInPreview(container: HTMLElement, rows: number): void {
    const size = naturalSize(this.element, rows)
    if (!size) return
    this.element.style.width = `${size.naturalW}px`
    this.element.style.height = `${size.naturalH}px`
    const { scale, translateY } = previewWindow({
      rows,
      cursorY: this.terminal.buffer.active.cursorY,
      ...size,
      containerW: container.offsetWidth || 220,
      containerH: container.offsetHeight || 150,
    })
    this.element.style.transform = `translateY(${translateY}px) scale(${scale})`
  }

  // xterm measures glyphs on an option change only; a renderer built while detached measured 0.
  private measureGlyphsWhereVisible(): void {
    const { letterSpacing } = this.terminal.options
    this.terminal.options.letterSpacing = (letterSpacing ?? 0) + 1
    this.terminal.options.letterSpacing = letterSpacing
  }

  private styleAsPreview(): void {
    this.element.style.transformOrigin = 'top left'
    this.element.style.pointerEvents = 'none'
    // A preview is for reading. Its xterm input stays out of the tab order, or
    // tabbing through Home would type into the session behind a thumbnail.
    this.terminal.textarea?.setAttribute('tabindex', '-1')
  }

  private restoreFromPreview(): void {
    this.terminal.textarea?.removeAttribute('tabindex')
    this.element.style.width = '100%'
    this.element.style.height = '100%'
    this.element.style.transform = ''
    this.element.style.transformOrigin = ''
    this.element.style.pointerEvents = ''
    this.element.parentElement?.removeChild(this.element)
  }

  // Remove from DOM without destroying the xterm instance. A caller that names the container it
  // mounted into leaves the terminal alone once it lives in another one (a breakout window).
  unmount(from?: HTMLElement): void {
    if (from && this.element.parentElement !== from) return
    this.disableWebgl()
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
    this.element.parentElement?.removeChild(this.element)
  }

  getSelection(): string {
    return this.terminal.getSelection()
  }

  dispose(): void {
    if (this.busyTimer !== null) {
      clearTimeout(this.busyTimer)
      this.busyTimer = null
    }
    this.stopLinkTracking?.()
    this.stopLinkTracking = null
    this.stopFontTracking()
    this.hooks?.onIdle?.()
    this.hooks?.onDispose?.()
    this.unmount()
    this.outputUnsubscribe?.()
    this.outputUnsubscribe = null
    this.terminal.dispose()
  }
}
