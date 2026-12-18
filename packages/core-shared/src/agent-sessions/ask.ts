/** One choice of a question the agent put to the operator. */
export interface AskOption {
  label: string
  description: string
}

/** What the ask hook writes for one terminal: a Notification, a Stop or a UserPromptSubmit from its agent,
 * or the start (`question`) and end (`answered`) of its AskUserQuestion picker. */
export interface AskReport {
  /** The terminal the agent is running in — this application's own session id. */
  terminal: string
  event: 'notification' | 'stop' | 'prompt' | 'question' | 'answered'
  message: string
  /** The choices of a question; empty for every other event. */
  options: AskOption[]
  notificationType: string | null
  /** What the operator sent, for a prompt; empty for every other event. */
  prompt: string
  at: string
}

/** What an agent is waiting to be told, and since when. */
export interface AgentAsk {
  message: string
  since: string
  /** Absent: any input answers it. `answer`: only the agent's answered report or an interrupt ends it. */
  endsOn?: 'answer'
  options?: AskOption[]
}

/** What a report does to the terminal's ask: raise it, lift it, or nothing. */
export type AskChange = { kind: 'set'; ask: AgentAsk } | { kind: 'clear' } | { kind: 'ignore' }

// Types: https://code.claude.com/docs/en/hooks (Notification). Elicitation answered: question gone.
const ANSWERED_TYPES: readonly string[] = ['elicitation_complete', 'elicitation_response']
// idle_prompt and agent_completed mean done (Stop covers it); auth_success is news. Unknown asks.
const NOT_AN_ASK: readonly string[] = ['idle_prompt', 'agent_completed', 'auth_success']

const stringOrEmpty = (value: unknown): string => (typeof value === 'string' ? value : '')

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null

const EVENTS: readonly unknown[] = ['notification', 'stop', 'prompt', 'question', 'answered']

function optionsOf(value: unknown): AskOption[] {
  if (!Array.isArray(value)) return []
  return value.map((item: unknown) => {
    const raw = typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {}
    // An unlabelled option keeps its place: the picker numbers options by position.
    return { label: stringOrEmpty(raw.label), description: stringOrEmpty(raw.description) }
  })
}

/** A report, or nothing for anything that is not one. */
export function parseAskReport(value: unknown): AskReport | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  const terminal = text(raw.terminal)
  if (terminal === null) return null
  if (!EVENTS.includes(raw.event)) return null
  return {
    terminal,
    event: raw.event as AskReport['event'],
    message: stringOrEmpty(raw.message),
    options: optionsOf(raw.options),
    notificationType: text(raw.notificationType),
    prompt: stringOrEmpty(raw.prompt),
    at: text(raw.at) ?? new Date().toISOString(),
  }
}

function questionOf(report: AskReport): AgentAsk {
  const ask: AgentAsk = { message: report.message, since: report.at, endsOn: 'answer' }
  return report.options.length > 0 ? { ...ask, options: report.options } : ask
}

export function askChangeOf(report: AskReport): AskChange {
  if (report.event === 'stop' || report.event === 'prompt' || report.event === 'answered')
    return { kind: 'clear' }
  if (report.event === 'question') return { kind: 'set', ask: questionOf(report) }
  const type = report.notificationType
  if (type !== null && ANSWERED_TYPES.includes(type)) return { kind: 'clear' }
  if (type !== null && NOT_AN_ASK.includes(type)) return { kind: 'ignore' }
  return { kind: 'set', ask: { message: report.message, since: report.at } }
}

/** Whether the agent is in a turn after this report: a prompt starts one, a stop ends it, a notification leaves it as it is. */
export function turnChangeOf(report: AskReport): boolean | null {
  if (report.event === 'prompt') return true
  return report.event === 'stop' ? false : null
}

// xterm reports focus gaining and losing as these, with no one typing.
const FOCUS_REPORTS: readonly string[] = ['\x1b[I', '\x1b[O']

/** Whether input is only the terminal reporting its focus, which answers nothing. */
export function isFocusReport(data: string): boolean {
  return FOCUS_REPORTS.includes(data)
}

// Arrows (CSI, and SS3 in application cursor mode), Tab and Shift+Tab move through a picker.
const NAVIGATION_KEYS: readonly string[] = [
  ...['A', 'B', 'C', 'D'].flatMap((letter) => [`\x1b[${letter}`, `\x1bO${letter}`]),
  '\t',
  '\x1b[Z',
]

/** Whether input only moves the choice in a picker, which answers nothing. */
export function isNavigationKey(data: string): boolean {
  return NAVIGATION_KEYS.includes(data)
}
