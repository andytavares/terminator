import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { app } from 'electron'
import { writeJsonAtomic } from '@terminator/extension-sdk/node'
import type { Handoff } from '../../../core-shared/src/schemas/handoff.schema.js'
import type { HandoffStore } from './handoff-store.js'
import { logger } from '../logger.js'

// What a conversation is told at SessionStart about the handoffs it is still waiting on: one
// file per Claude conversation id, which `claude --resume` keeps, read by the hook script.

/** Where the files live; the hook command passes it to the script. */
export function handoffContextDirectory(): string {
  return path.join(app.getPath('userData'), 'integrations', 'handoff-context')
}

/** The open handoffs as context for the agent that asked for them; null when none is open. */
export function handoffContextMarkdown(handoffs: Handoff[]): string | null {
  const open = handoffs.filter((handoff) => handoff.status === 'open')
  if (open.length === 0) return null
  return [
    'You asked the person for these handoffs, still open:',
    ...open.map((handoff) => `- #${handoff.id} ${handoff.title} (done when: ${handoff.doneWhen})`),
    'Check them with list_handoffs, and call complete_handoff once you have verified one is done.',
  ].join('\n')
}

/** Each conversation's open handoffs, by Claude conversation id. */
function openBySession(handoffs: Handoff[]): Map<string, Handoff[]> {
  const bySession = new Map<string, Handoff[]>()
  for (const handoff of handoffs) {
    if (handoff.status !== 'open' || handoff.claudeSessionId === null) continue
    bySession.set(handoff.claudeSessionId, [
      ...(bySession.get(handoff.claudeSessionId) ?? []),
      handoff,
    ])
  }
  return bySession
}

/** One file per conversation with open handoffs; the files of every other conversation go. */
async function writeHandoffContexts(handoffs: Handoff[]): Promise<void> {
  const directory = handoffContextDirectory()
  const bySession = openBySession(handoffs)
  await fs.mkdir(directory, { recursive: true })
  const stale = (await fs.readdir(directory)).filter(
    (name) => name.endsWith('.json') && !bySession.has(name.slice(0, -'.json'.length))
  )
  await Promise.all(stale.map((name) => fs.rm(path.join(directory, name), { force: true })))
  await Promise.all(
    [...bySession].map(([sessionId, open]) =>
      writeJsonAtomic(path.join(directory, `${sessionId}.json`), {
        markdown: handoffContextMarkdown(open),
      })
    )
  )
}

/** Keep the files in step with the store: once now, then after every change. */
export function startHandoffContextWriter(store: Pick<HandoffStore, 'list' | 'onChanged'>): void {
  // One write at a time, in order: each carries the full list, so the last one wins.
  let writing = Promise.resolve()
  const enqueue = (next: () => Promise<void>) => {
    writing = writing
      .then(next)
      .catch((error) => logger.error('could not write handoff context', { error: String(error) }))
  }
  store.onChanged((handoffs) => enqueue(() => writeHandoffContexts(handoffs)))
  enqueue(async () => writeHandoffContexts(await store.list()))
}
