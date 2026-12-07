/**
 * Client entry for agent-questions-scroll.spec.ts: mounts the real AgentView behind a stub
 * `electronAPI` with ten open questions, so plain Chromium can lay it out without Electron.
 */
import React from 'react'
import { createRoot } from 'react-dom/client'
import type { AgentQuestionsAsk } from '../../packages/core-shared/src/types/index'
import { AgentView } from '../../packages/core-renderer/src/components/agent/AgentView'
import { useSessionStore } from '../../packages/core-renderer/src/stores/session.store'
import { terminalSessionOf } from '../../packages/test-support/src/renderer-stores'
import { electronApiOf } from '../../packages/test-support/src/electron-api'

declare global {
  interface Window {
    __ANSWERS__: unknown[]
  }
}

const SESSION = 'agent-1'

/** Ten single-choice questions with a free-text field each, as Claude's adapter sends them. */
const questions: AgentQuestionsAsk = {
  sessionId: SESSION,
  requestId: 'questions-1',
  message: 'Please answer the following questions.',
  fields: Array.from({ length: 10 }, (_, i) => [
    {
      key: `question_${i}`,
      input: 'one' as const,
      title: `Store ${i + 1}`,
      description: `Question ${i + 1}: which store?`,
      choices: ['Postgres', 'SQLite', 'Redis'].map((value) => ({
        value,
        title: value,
        description: null,
      })),
    },
    {
      key: `question_${i}_custom`,
      input: 'text' as const,
      title: 'Other',
      description: null,
      choices: [],
    },
  ]).flat(),
}

const never = () => () => {}
const ok = <T,>(data: T) => Promise.resolve({ data })

window.__ANSWERS__ = []
window.electronAPI = electronApiOf({
  usage: { recordUse: () => ok(true) },
  agents: {
    history: () => Promise.resolve({ data: [], at: [] }),
    openAsks: () => ok([questions]),
    answerQuestions: (input) => {
      window.__ANSWERS__.push(input)
      return ok(true)
    },
    queueGet: () => ok([]),
    babysitGet: () => ok({ on: false, status: null }),
    onUpdate: never,
    onPermission: never,
    onPermissionSettled: never,
    onEnd: never,
    onQueueChanged: never,
    onBabysitChanged: never,
  },
})

useSessionStore.setState({
  sessions: new Map([
    [SESSION, terminalSessionOf({ id: SESSION, projectId: 'p1', surface: 'agent', cwd: '/r' })],
  ]),
})

createRoot(document.getElementById('app')!).render(<AgentView sessionId={SESSION} />)
