import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { app } from 'electron'
import type { IssueLink, TrackerId } from '../../../core-shared/src/types/index.js'
import { onProjectDelete } from '../extensions/workspace-events.js'
import { writeJsonAtomic } from '@terminator/extension-sdk/node'

// A project's attachment to one issue.
//
// Kept beside core's workspace store rather than inside it: this is the
// feature's own state, keyed to a project, and removing the feature should
// remove exactly its own files. The workspace store is read by every other
// surface in the application and does not need a field for this.
//
// Held in memory and mirrored to disk. Every reader — the sidebar badge, the
// agent-context builder, the extension API — is synchronous and on a hot path,
// and none of them should await a file read to decide whether to draw a badge.

const FILE_NAME = 'issue-links.json'

const links = new Map<string, IssueLink>()

function filePath(): string {
  return path.join(app.getPath('userData'), FILE_NAME)
}

async function persist(): Promise<void> {
  await writeJsonAtomic(filePath(), [...links.values()])
}

/** Read what was stored. Called once at startup; safe to call again. */
export async function loadLinks(): Promise<void> {
  links.clear()
  let parsed: unknown
  try {
    parsed = JSON.parse(await fs.readFile(filePath(), 'utf8'))
  } catch {
    // Missing or unreadable means no links, never a failed startup.
    return
  }
  if (!Array.isArray(parsed)) return
  for (const entry of parsed) {
    const link = storedLink(entry)
    if (link !== null) links.set(link.projectId, link)
  }
}

/** One entry of the file as a link, or null when it is not one. The file is on disk and
 * hand-editable. A null or a bare string in it used to throw, which took out every *other* link
 * the operator had. */
function storedLink(entry: unknown): IssueLink | null {
  if (typeof entry !== 'object' || entry === null) return null
  const link = entry as Partial<IssueLink>
  if (typeof link.projectId !== 'string' || typeof link.key !== 'string') return null
  if (link.tracker !== 'linear') return null
  return {
    projectId: link.projectId,
    tracker: link.tracker,
    key: link.key,
    injectContext: link.injectContext !== false,
    linkedAt: typeof link.linkedAt === 'string' ? link.linkedAt : new Date().toISOString(),
  }
}

export interface SetLinkInput {
  projectId: string
  tracker: TrackerId
  key: string
  /** Omitted keeps whatever this project had, or defaults on for a first link. */
  injectContext?: boolean
}

/**
 * Attach an issue to a project, replacing whatever was there (FR-033).
 *
 * The injection setting is deliberately sticky: an operator who turned it off
 * for a project meant it for that project, and relinking to a different issue
 * should not quietly turn it back on.
 */
export async function setLink(input: SetLinkInput): Promise<IssueLink> {
  const previous = links.get(input.projectId)
  const link: IssueLink = {
    projectId: input.projectId,
    tracker: input.tracker,
    key: input.key,
    injectContext: input.injectContext ?? previous?.injectContext ?? true,
    linkedAt: new Date().toISOString(),
  }
  links.set(input.projectId, link)
  await persist()
  return link
}

export function getLink(projectId: string): IssueLink | null {
  return links.get(projectId) ?? null
}

/** Every project that has an issue linked. */
export function linkedProjectIds(): string[] {
  return [...links.keys()]
}

export async function setInjectContext(projectId: string, inject: boolean): Promise<void> {
  const existing = links.get(projectId)
  if (existing === undefined) return
  links.set(projectId, { ...existing, injectContext: inject })
  await persist()
}

export async function clearLink(projectId: string): Promise<void> {
  if (!links.delete(projectId)) return
  await persist()
}

/**
 * Discard a link when its project goes (FR-008).
 *
 * The in-memory map is updated synchronously inside the event, because every
 * reader consults it immediately; the write follows.
 */
export function registerLinkGarbageCollection(): () => void {
  return onProjectDelete((projectId) => {
    if (!links.has(projectId)) return
    links.delete(projectId)
    void persist()
  })
}
