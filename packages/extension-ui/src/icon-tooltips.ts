import './extension-ui.css'

/** How long the pointer rests on a control before its name shows.
 * @internal */
export const TOOLTIP_DELAY_MS = 500

const CONTROL = 'button, a[href], [role="button"]'
const GAP_PX = 6

/** A control whose title or aria-label names it, unless its visible text already says so.
 * An icon with a badge count is named: the count is not the name. */
function namedControl(target: Element): { control: HTMLElement; text: string } | null {
  const control = target.closest<HTMLElement>(CONTROL)
  const text = control?.getAttribute('title') ?? control?.getAttribute('aria-label')
  if (!control || !text || control.textContent?.includes(text)) return null
  return { control, text }
}

/** The nearest data-tooltip element names itself, so a glyph inside a button shows its own text,
 * not the button's; otherwise the control around the target. Null for anything else. */
function namedIcon(target: EventTarget | null): { control: HTMLElement; text: string } | null {
  if (!(target instanceof Element)) return null
  const marked = target.closest<HTMLElement>('[data-tooltip]')
  if (marked) return { control: marked, text: marked.dataset.tooltip ?? '' }
  return namedControl(target)
}

/** Below the control, or above it when there is no room below; never past the window's sides. */
function place(tip: HTMLElement, control: HTMLElement): void {
  const box = control.getBoundingClientRect()
  const { innerWidth, innerHeight } = tip.ownerDocument.defaultView ?? window
  const below = box.bottom + GAP_PX
  const top = below + tip.offsetHeight > innerHeight ? box.top - GAP_PX - tip.offsetHeight : below
  const centred = box.left + box.width / 2 - tip.offsetWidth / 2
  const left = Math.min(Math.max(GAP_PX, centred), innerWidth - tip.offsetWidth - GAP_PX)
  tip.style.top = `${Math.max(GAP_PX, top)}px`
  tip.style.left = `${left}px`
}

/** The one tooltip element, shown in the top layer so a modal dialog cannot cover it. */
function createTip(doc: Document): HTMLElement {
  const tip = doc.createElement('div')
  tip.className = 'tmui-tooltip'
  // The control already carries this name; a screen reader would hear it twice.
  tip.setAttribute('aria-hidden', 'true')
  tip.popover = 'manual'
  tip.hidden = true
  doc.body.appendChild(tip)
  return tip
}

/** A title the tooltip took off a control, and the aria-label it lent so the name stays. */
interface Held {
  control: HTMLElement
  title: string | null
  lentLabel: string | null
}

/** Takes the title off so the native tooltip does not draw the same name a second time, late. A
 * control that only its title names (no label, no text) keeps that name as an aria-label meanwhile. */
function holdTitle(control: HTMLElement): Held {
  const title = control.getAttribute('title')
  const named = control.hasAttribute('aria-label') || control.hasAttribute('aria-labelledby')
  const lentLabel = title !== null && !named && !control.textContent?.trim() ? title : null
  control.removeAttribute('title')
  if (lentLabel !== null) control.setAttribute('aria-label', lentLabel)
  return { control, title, lentLabel }
}

/** Puts back what holdTitle took. A title set meanwhile is the page's newer one, since React reuses
 * a button for its next state, so it stays. */
function giveTitleBack({ control, title, lentLabel }: Held): void {
  if (title !== null && !control.hasAttribute('title')) control.setAttribute('title', title)
  if (lentLabel !== null && control.getAttribute('aria-label') === lentLabel) {
    control.removeAttribute('aria-label')
  }
}

/** Shows and hides the tooltip for one control at a time. */
function tooltipController(doc: Document) {
  const tip = createTip(doc)
  let held: Held | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  const hide = (): void => {
    clearTimeout(timer)
    if (held) giveTitleBack(held)
    held = null
    tip.hidden = true
    tip.hidePopover()
  }
  const show = ({ control, text }: { control: HTMLElement; text: string }): void => {
    hide()
    held = holdTitle(control)
    tip.textContent = text
    tip.hidden = false
    tip.showPopover()
    place(tip, control)
  }
  const showLater = (named: { control: HTMLElement; text: string }): void => {
    hide()
    timer = setTimeout(() => show(named), TOOLTIP_DELAY_MS)
  }
  return { tip, show, showLater, hide, isOn: (control: Element) => control === held?.control }
}

type Tips = ReturnType<typeof tooltipController>
type Listeners = [string, (e: Event) => void][]

/** The pointer resting on a control, and leaving it. */
function pointerListeners(tips: Tips): Listeners {
  const onOver = (e: Event): void => {
    const named = namedIcon(e.target)
    if (named && !tips.isOn(named.control)) tips.showLater(named)
  }
  const onOut = (e: Event): void => {
    const next = (e as PointerEvent).relatedTarget
    if (!(next instanceof Node && namedIcon(e.target)?.control.contains(next))) tips.hide()
  }
  return [
    ['pointerover', onOver],
    ['pointerout', onOut],
  ]
}

/** Keyboard focus reaching a control and leaving it; a click's focus does not count. */
function focusListeners(tips: Tips): Listeners {
  // Focus that follows a click is not a keyboard user arriving; the tooltip would linger.
  let pointerLast = false
  const showOnFocus = (e: Event): void => {
    const named = namedIcon(e.target)
    if (named && !pointerLast) tips.show(named)
  }
  const hideOnBlur = (e: Event): void => {
    if (e.target instanceof Element && tips.isOn(e.target)) tips.hide()
  }
  const noteKey = (e: Event): void => {
    pointerLast = false
    if ((e as KeyboardEvent).key === 'Escape') tips.hide()
  }
  const notePointerDown = (): void => {
    pointerLast = true
    tips.hide()
  }
  return [
    ['focusin', showOnFocus],
    ['focusout', hideOnBlur],
    ['keydown', noteKey],
    ['pointerdown', notePointerDown],
  ]
}

/** Names each icon-only control on hover or focus, from its title or aria-label, and any data-tooltip element from that attribute; drawn, because no
 * native tooltip appeared in an extension's overlaid view. Returns the uninstaller. */
export function installIconTooltips(doc: Document = document): () => void {
  const tips = tooltipController(doc)
  const listeners = [...pointerListeners(tips), ...focusListeners(tips)]
  for (const [type, listener] of listeners) doc.addEventListener(type, listener, true)
  return () => {
    for (const [type, listener] of listeners) doc.removeEventListener(type, listener, true)
    tips.hide()
    tips.tip.remove()
  }
}
