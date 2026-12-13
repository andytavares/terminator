import type { BrowserWindow } from 'electron'
import { registerInvokeTable, dataRow } from './invoke-table.js'
import { sendToWindow } from '../safe-send.js'
import { onFirstPrompt } from '../agents/ask-watcher.js'
import { nameSession as nameFromPrompt } from '../sessions/session-namer.js'
import { getGlobalSettings } from '../storage/settings-store.js'
import { SessionNameInputSchema } from '../../../core-shared/src/schemas/session-name.schema.js'
import { quickName, type SessionNameSuggestion } from '../../../core-shared/src/session-names.js'

// Core-only. Names sessions from their first prompt: on request, and for a Claude Code session
// in any terminal when its first prompt arrives through the hook (ask-watcher.ts).

export interface SessionNameHandlerDeps {
  getWindow: () => BrowserWindow | null
  /** @internal Specs pass fakes. */
  nameSession?: (prompt: string) => Promise<SessionNameSuggestion>
  enabled?: () => boolean
}

const namingOn = (): boolean => getGlobalSettings().ui.nameSessionsFromPrompt

export function registerSessionNameHandlers({
  getWindow,
  nameSession = nameFromPrompt,
  enabled = namingOn,
}: SessionNameHandlerDeps): void {
  registerInvokeTable([
    dataRow('sessions:suggest-name', SessionNameInputSchema, ({ text }) => nameSession(text)),
  ])
  // The quick name goes out at once, so the tab doesn't wait on claude -p for a name.
  onFirstPrompt((sessionId, prompt) => {
    if (!enabled()) return
    const send = (named: SessionNameSuggestion): void =>
      sendToWindow(getWindow(), 'sessions:named', { sessionId, ...named })
    send({ name: quickName(prompt), source: { kind: 'prompt' } })
    void nameSession(prompt).then(send)
  })
}
