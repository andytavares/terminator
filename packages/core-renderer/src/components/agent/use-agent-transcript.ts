import { useEffect, useState } from 'react'
import type { AgentConfigOption, AgentPermissionAsk, AgentUpdate } from '@terminator/extension-sdk'
import type { AgentQuestionsAsk } from '../../../../core-shared/src/types/index'
import type { AgentFolders, QueuedMessage } from '../../../../core-shared/src/schemas/agents.schema'
import { emptyTranscript, foldHistory, foldUpdates, type Transcript } from './fold-updates'

/** What an agent waits on a person for: a tool call to allow, or questions to answer. */
export type AgentAsk = AgentPermissionAsk | AgentQuestionsAsk

export interface AgentTranscriptState {
  transcript: Transcript
  asks: AgentAsk[]
  /** When this view last saw an ask answered: the agent works again from then. */
  answeredAt: number | null
  /** How the agent exited; null while it runs. */
  exited: AgentExit | null
}

export interface AgentExit {
  exitCode: number | null
}

interface Pushed {
  update: AgentUpdate
  position: number
  at: number
}

/** The updates a session has had so far, then each one as it arrives. */
function useTranscript(sessionId: string): Transcript {
  const [transcript, setTranscript] = useState(emptyTranscript)
  useEffect(() => {
    const api = window.electronAPI.agents
    // Electron sends a push and the history's reply down two pipes, so either can arrive first.
    // An update's position in the history says whether the history holds it.
    let next: number | null = null
    const early: Pushed[] = []
    const fold = ({ update, position, at }: Pushed): void => {
      if (next === null || position < next) return
      next = position + 1
      setTranscript((current) => foldUpdates(current, update, at))
    }
    const unsubscribe = api.onUpdate((payload) => {
      if (payload.sessionId !== sessionId) return
      if (next === null) early.push(payload)
      else fold(payload)
    })
    void api.history({ sessionId }).then((reply) => {
      const history = 'data' in reply ? reply : { data: [], at: [] }
      next = history.data.length
      setTranscript(foldHistory(history))
      early.forEach(fold)
    })
    return unsubscribe
  }, [sessionId])
  return transcript
}

/** The asks waiting on a person: the open ones, those that arrive, minus those settled. */
function useOpenAsks(sessionId: string): Pick<AgentTranscriptState, 'asks' | 'answeredAt'> {
  const [asks, setAsks] = useState<AgentAsk[]>([])
  const [answeredAt, setAnsweredAt] = useState<number | null>(null)
  useEffect(() => {
    const api = window.electronAPI.agents
    const add = (ask: AgentAsk): void =>
      setAsks((current) =>
        current.some((a) => a.requestId === ask.requestId) ? current : [...current, ask]
      )
    void api.openAsks().then((reply) => {
      if ('data' in reply) reply.data.filter((a) => a.sessionId === sessionId).forEach(add)
    })
    const stopAsks = api.onPermission((p) => p.sessionId === sessionId && add(p.ask))
    const stopSettled = api.onPermissionSettled((p) => {
      if (p.sessionId !== sessionId) return
      setAnsweredAt(Date.now())
      setAsks((current) => current.filter((a) => a.requestId !== p.requestId))
    })
    return () => {
      stopAsks()
      stopSettled()
    }
  }, [sessionId])
  return { asks, answeredAt }
}

function useExited(sessionId: string): AgentExit | null {
  const [exited, setExited] = useState<AgentExit | null>(null)
  useEffect(
    () =>
      window.electronAPI.agents.onEnd(
        (p) => p.sessionId === sessionId && setExited({ exitCode: p.exitCode })
      ),
    [sessionId]
  )
  return exited
}

export function useAgentTranscript(sessionId: string): AgentTranscriptState {
  return {
    transcript: useTranscript(sessionId),
    ...useOpenAsks(sessionId),
    exited: useExited(sessionId),
  }
}

/** The follow-up messages waiting for the turn to end; changing them tells main. */
export function useFollowUpQueue(
  sessionId: string
): [QueuedMessage[], (messages: QueuedMessage[]) => void] {
  const [messages, setMessages] = useState<QueuedMessage[]>([])
  useEffect(() => {
    // The queue lives in main; a tab that opens later reads what is there, then follows changes.
    void window.electronAPI.agents.queueGet({ sessionId }).then((answer) => {
      if ('data' in answer) setMessages(answer.data)
    })
    return window.electronAPI.agents.onQueueChanged((p) => {
      if (p.sessionId === sessionId) setMessages(p.messages)
    })
  }, [sessionId])
  const change = (next: QueuedMessage[]): void => {
    setMessages(next)
    void window.electronAPI.agents.queueSet({ sessionId, messages: next })
  }
  return [messages, change]
}

export interface BabysitState {
  on: boolean
  status: string | null
}

/** The session's Babysit mode and the status line an extension set. Main holds both, so a
 * second window shows what the first one set. */
export function useBabysit(sessionId: string): BabysitState {
  const [babysit, setBabysit] = useState<BabysitState>({ on: false, status: null })
  useEffect(() => {
    void window.electronAPI.agents.babysitGet({ sessionId }).then((answer) => {
      if ('data' in answer) setBabysit(answer.data)
    })
    return window.electronAPI.agents.onBabysitChanged((p) => {
      if (p.sessionId === sessionId) setBabysit({ on: p.on, status: p.status })
    })
  }, [sessionId])
  return babysit
}

/** The settings the session's agent offers (agent, model, effort…) and the choice each holds.
 * Main holds them, and pushes the agent's own answer after a change. */
export function useAgentConfig(sessionId: string): AgentConfigOption[] {
  // Kept with the session they belong to, so a switch shows nothing until the new ones come.
  const [held, setHeld] = useState<{ sessionId: string; options: AgentConfigOption[] }>()
  useEffect(() => {
    // A push that lands while the first read is out is newer than that read's answer.
    let pushed = false
    void window.electronAPI.agents.configGet({ sessionId }).then((answer) => {
      if (!pushed && 'data' in answer) setHeld({ sessionId, options: answer.data })
    })
    return window.electronAPI.agents.onConfigChanged((p) => {
      if (p.sessionId !== sessionId) return
      pushed = true
      setHeld({ sessionId, options: p.configOptions })
    })
  }, [sessionId])
  return held?.sessionId === sessionId ? held.options : []
}

/** Where the session's agent works and the folder change it waits for. Main holds them, and
 * pushes each change; null until main answers, and for a session it does not know. */
export function useAgentFolders(sessionId: string): AgentFolders | null {
  // Kept with the session they belong to, so a switch shows nothing until the new ones come.
  const [held, setHeld] = useState<{ sessionId: string; folders: AgentFolders | null }>()
  useEffect(() => {
    // A push that lands while the first read is out is newer than that read's answer.
    let pushed = false
    let left = false
    void window.electronAPI.agents.foldersGet({ sessionId }).then((answer) => {
      if (!pushed && !left && 'data' in answer) setHeld({ sessionId, folders: answer.data })
    })
    const stop = window.electronAPI.agents.onFoldersChanged((p) => {
      if (p.sessionId !== sessionId) return
      pushed = true
      setHeld({ sessionId, folders: p.folders })
    })
    return () => {
      left = true
      stop()
    }
  }, [sessionId])
  return held?.sessionId === sessionId ? held.folders : null
}
