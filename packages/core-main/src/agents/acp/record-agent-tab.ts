import type { AgentConversation, SessionSnapshot } from '../../../../core-shared/src/types/index.js'
import { setAgent } from '../../sessions/session-record-store.js'
import { projectPlace } from '../../sessions/session-snapshot.js'
import { transcriptPathFor } from '../transcript-path.js'

/** An agent session that opened a tab: the facts a session record needs. */
export interface AgentTab {
  sessionId: string
  agentId: string
  cwd: string
  additionalDirectories?: string[]
  tab: { projectId: string; title: string }
}

/** @internal */
export function conversationOfTab(session: AgentTab, capturedAt: string): AgentConversation {
  return {
    agentId: session.agentId,
    transport: 'acp',
    sessionId: session.sessionId,
    transcriptPath:
      session.agentId === 'claude' ? transcriptPathFor(session.cwd, session.sessionId) : null,
    cwd: session.cwd,
    branch: null,
    capturedAt,
    ...(session.additionalDirectories?.length
      ? { additionalDirectories: session.additionalDirectories }
      : {}),
  }
}

/** Keeps the conversation of an agent tab on the session record, so Resume can bring it back. */
export function recordAgentTab(session: AgentTab, now: () => string): void {
  const startedAt = now()
  const snapshot: SessionSnapshot = {
    sessionId: session.sessionId,
    projectId: session.tab.projectId,
    ...projectPlace(session.tab.projectId),
    tabTitle: session.tab.title,
    shell: null,
    startedAt,
  }
  void setAgent(snapshot, conversationOfTab(session, startedAt))
}
