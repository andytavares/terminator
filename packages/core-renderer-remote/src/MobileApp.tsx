import React, { useState, useEffect } from 'react'
import {
  listWorkspaces,
  listTerminals,
  createTerminal,
  assignTerminalWorkspace,
  answerTerminal,
} from './api/remote-client'
import type { Workspace, TerminalSession } from './api/remote-client'
import { MobileTerminalList } from './components/MobileTerminalList'
import { MobileTerminalView } from './components/MobileTerminalView'
import { MobileBugReport } from './components/MobileBugReport'
import { basename, terminalTitle } from './terminal-title'

type TerminalRoute = { view: 'terminal'; sessionId: string; cwd: string }
type Route = { view: 'list' } | TerminalRoute | { view: 'report' }

export function MobileApp() {
  const [route, setRoute] = useState<Route>({ view: 'list' })
  const { workspaces, terminals, refreshTerminals, answer } = useListings()

  const handleCreateTerminal = async (_workspaceId: string, folderPath: string) => {
    const sessionId = await createTerminalInFolder(folderPath)
    if (sessionId !== null) setRoute({ view: 'terminal', sessionId, cwd: folderPath })
  }

  if (route.view === 'terminal') {
    const handleBack = () => {
      refreshTerminals()
      setRoute({ view: 'list' })
    }
    return <TerminalScreen route={route} terminals={terminals} onBack={handleBack} />
  }

  if (route.view === 'report') return <MobileBugReport onBack={() => setRoute({ view: 'list' })} />

  return (
    <MobileTerminalList
      workspaces={workspaces}
      terminals={terminals}
      onSelectTerminal={({ sessionId, cwd }) => setRoute({ view: 'terminal', sessionId, cwd })}
      onCreateTerminal={handleCreateTerminal}
      onAssignWorkspace={async (sessionId, workspaceId) => {
        await assignTerminalWorkspace(sessionId, workspaceId).catch(() => undefined)
        refreshTerminals()
      }}
      onReportBug={() => setRoute({ view: 'report' })}
      onAnswer={answer}
    />
  )
}

interface TerminalScreenProps {
  route: TerminalRoute
  terminals: TerminalSession[]
  onBack: () => void
}

/** The open terminal, headed by its task; a terminal just made is not listed yet, so its folder heads it. */
function TerminalScreen({ route, terminals, onBack }: TerminalScreenProps) {
  const shown = terminals.find((t) => t.sessionId === route.sessionId)
  return (
    <MobileTerminalView
      sessionId={route.sessionId}
      title={shown ? terminalTitle(shown) : basename(route.cwd)}
      branch={shown?.branch}
      onBack={onBack}
    />
  )
}

/** The desktop reports a question until the terminal prints again, so the phone stops offering
 * one it answered. A different question in that terminal is offered again. A refused answer
 * needs nothing more: the question was already answered. */
function useAnswers(listed: TerminalSession[], refreshTerminals: () => void) {
  const [answered, setAnswered] = useState<ReadonlyMap<string, string>>(new Map())
  const answer = (sessionId: string, number: number): void => {
    const question = listed.find((t) => t.sessionId === sessionId)?.choicePrompt?.question
    if (question !== undefined) setAnswered((now) => new Map(now).set(sessionId, question))
    void answerTerminal(sessionId, number)
      .catch(() => undefined)
      .then(refreshTerminals)
  }
  const terminals = listed.map((t) =>
    t.choicePrompt && answered.get(t.sessionId) === t.choicePrompt.question
      ? { ...t, choicePrompt: null }
      : t
  )
  return { terminals, answer }
}

/** A new terminal in the folder, or null when the server would not make one. */
async function createTerminalInFolder(folderPath: string): Promise<string | null> {
  try {
    const { sessionId } = await createTerminal({ cwd: folderPath, tabTitle: 'Remote' })
    return sessionId
  } catch {
    // silently ignore — toast can be added later
    return null
  }
}

/** The workspaces and terminals the list shows, loaded once on mount, and the answer to an ask.
 * A failed read leaves them as they were. */
function useListings() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([])
  const [terminals, setTerminals] = useState<TerminalSession[]>([])
  const refreshTerminals = () => {
    listTerminals()
      .then(setTerminals)
      .catch(() => undefined)
  }

  useEffect(() => {
    listWorkspaces()
      .then(setWorkspaces)
      .catch(() => undefined)
    listTerminals()
      .then(setTerminals)
      .catch(() => undefined)
  }, [])
  const answers = useAnswers(terminals, refreshTerminals)
  return { workspaces, terminals: answers.terminals, refreshTerminals, answer: answers.answer }
}
