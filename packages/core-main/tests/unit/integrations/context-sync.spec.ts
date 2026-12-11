import { describe, it, expect, beforeEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { Issue } from '../../../../core-shared/src/types/index'
import { makeTempDir } from '../../../../test-support/src/temp-dir'

let userData: string
let projectDir: string

vi.mock('electron', () => ({ app: { getPath: () => userData } }))

vi.mock('electron-store', async () =>
  (await import('../../../../test-support/src/stores')).inMemoryElectronStore()
)

let workspaces: typeof import('../../../src/storage/workspace-store')
let links: typeof import('../../../src/integrations/issue-link-store')
let workspaceId: string
let P: string

function addProject(name: string, worktreePath?: string): string {
  const added = workspaces.createProject({ workspaceId, name, worktreePath, isWorktree: false })
  if (!('project' in added)) throw new Error(added.error)
  return added.project.id
}

function issue(over: Partial<Issue> = {}): Issue {
  return {
    tracker: 'linear',
    id: 'id-1',
    key: 'TAV-42',
    title: 'Unify Linear connections',
    url: 'https://linear.app/tav/issue/TAV-42',
    state: { name: 'In Progress', type: 'started' },
    assignee: null,
    description: 'Body',
    labels: [],
    branchName: null,
    completed: false,
    updatedAt: '2026-08-22T00:00:00Z',
    comments: [],
    ...over,
  }
}

function service(get = vi.fn().mockResolvedValue(issue())) {
  return { get } as never
}

async function load() {
  return import('../../../src/integrations/context-sync')
}

function contextFile(): string {
  return path.join(userData, 'integrations', 'context', `${P}.json`)
}

function settingsFile(): string {
  return path.join(projectDir, '.claude', 'settings.local.json')
}

beforeEach(async () => {
  vi.resetModules()
  userData = makeTempDir('context-sync-ud-')
  projectDir = makeTempDir('context-sync-proj-')
  workspaces = await import('../../../src/storage/workspace-store')
  links = await import('../../../src/integrations/issue-link-store')
  const created = workspaces.createWorkspace({
    name: 'repo',
    folderPath: '/repo/root',
    color: '#4A90E2',
    tags: [],
  })
  if (!('workspace' in created)) throw new Error(created.error)
  workspaceId = created.workspace.id
  P = addProject('worktree', projectDir)
  await links.setLink({ projectId: P, tracker: 'linear', key: 'TAV-42' })
})

describe('projectDirectory', () => {
  it('prefers a project’s own worktree', async () => {
    const mod = await load()
    expect(mod.projectDirectory(P)).toBe(projectDir)
  })

  it('falls back to the workspace folder for a plain project', async () => {
    const plain = addProject('plain')
    const mod = await load()
    expect(mod.projectDirectory(plain)).toBe('/repo/root')
  })

  it('is null for a project that no longer exists', async () => {
    workspaces.deleteProject(P)
    const mod = await load()
    expect(mod.projectDirectory(P)).toBeNull()
  })
})

describe('syncProjectContext — linked and injecting', () => {
  it('writes the context file the hook will read', async () => {
    const mod = await load()
    await mod.syncProjectContext(P, service())

    expect(fs.existsSync(contextFile())).toBe(true)
    const written = JSON.parse(fs.readFileSync(contextFile(), 'utf8'))
    expect(written.markdown).toContain('TAV-42')
    expect(written.projectId).toBe(P)
  })

  it('registers the hook in the project’s own settings', async () => {
    const mod = await load()
    await mod.syncProjectContext(P, service())

    const settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))
    expect(settings.hooks.SessionStart).toHaveLength(1)
    expect(JSON.stringify(settings)).toContain('ELECTRON_RUN_AS_NODE=1')
    expect(JSON.stringify(settings)).toContain(P)
  })
})

describe('syncProjectContext — repeated and failed syncs', () => {
  it('returns the context so a caller can report its size', async () => {
    const mod = await load()
    const context = await mod.syncProjectContext(P, service())
    expect(context?.chars).toBeGreaterThan(0)
  })

  it('is idempotent', async () => {
    const mod = await load()
    await mod.syncProjectContext(P, service())
    await mod.syncProjectContext(P, service())

    const settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))
    expect(settings.hooks.SessionStart).toHaveLength(1)
  })

  it('keeps the previous context when the tracker cannot be reached', async () => {
    const mod = await load()
    await mod.syncProjectContext(P, service())
    const before = fs.readFileSync(contextFile(), 'utf8')

    await mod.syncProjectContext(P, service(vi.fn().mockRejectedValue(new Error('offline'))))

    // A tracker outage must not cost the operator the context they had.
    expect(fs.readFileSync(contextFile(), 'utf8')).toBe(before)
  })

  it('writes nothing when the issue simply does not exist', async () => {
    const mod = await load()
    const context = await mod.syncProjectContext(P, service(vi.fn().mockResolvedValue(null)))
    expect(context).toBeNull()
    expect(fs.existsSync(contextFile())).toBe(false)
  })
})

describe('syncProjectContext — not injecting', () => {
  it('removes everything when injection is off', async () => {
    const mod = await load()
    await mod.syncProjectContext(P, service())
    expect(fs.existsSync(contextFile())).toBe(true)

    await links.setInjectContext(P, false)
    await mod.syncProjectContext(P, service())

    expect(fs.existsSync(contextFile())).toBe(false)
    expect(fs.existsSync(settingsFile())).toBe(false)
  })

  it('removes everything when the link is gone', async () => {
    const mod = await load()
    await mod.syncProjectContext(P, service())

    await links.clearLink(P)
    await mod.syncProjectContext(P, service())

    expect(fs.existsSync(contextFile())).toBe(false)
    expect(fs.readdirSync(projectDir)).toEqual([])
  })

  it('does not call the tracker at all when injection is off', async () => {
    await links.setInjectContext(P, false)
    const get = vi.fn()
    const mod = await load()
    await mod.syncProjectContext(P, service(get))
    expect(get).not.toHaveBeenCalled()
  })
})

describe('syncProjectContext — unwritable project (FR-026)', () => {
  it('rejects rather than pretending it worked', async () => {
    // A file where `.claude` should be: no one can write the hook into it.
    fs.writeFileSync(path.join(projectDir, '.claude'), '')
    const mod = await load()
    await expect(mod.syncProjectContext(P, service())).rejects.toThrow()
  })
})

describe('clearProjectContext', () => {
  it('leaves the project directory exactly as it found it (SC-010)', async () => {
    const before = fs.readdirSync(projectDir)
    const mod = await load()
    await mod.syncProjectContext(P, service())
    await mod.clearProjectContext(P)

    expect(fs.readdirSync(projectDir)).toEqual(before)
    expect(fs.existsSync(contextFile())).toBe(false)
  })

  it('is harmless for a project that was never linked', async () => {
    const mod = await load()
    await expect(mod.clearProjectContext(P)).resolves.toBeUndefined()
  })

  it('copes with a project whose directory has gone', async () => {
    const mod = await load()
    await mod.syncProjectContext(P, service())
    workspaces.deleteProject(P)
    await expect(mod.clearProjectContext(P)).resolves.toBeUndefined()
    expect(fs.existsSync(contextFile())).toBe(false)
  })
})

describe('previewProjectContext (FR-023)', () => {
  it('returns what a session would receive, without writing anything', async () => {
    const mod = await load()
    const preview = await mod.previewProjectContext(P, service())

    expect(preview?.markdown).toContain('TAV-42')
    expect(fs.existsSync(contextFile())).toBe(false)
    expect(fs.existsSync(settingsFile())).toBe(false)
  })

  it('matches the file that sync writes, character for character', async () => {
    const mod = await load()
    const preview = await mod.previewProjectContext(P, service())
    await mod.syncProjectContext(P, service())
    const written = JSON.parse(fs.readFileSync(contextFile(), 'utf8'))

    expect(preview?.markdown).toBe(written.markdown)
    expect(preview?.chars).toBe(written.chars)
  })

  it('is null for an unlinked project', async () => {
    await links.clearLink(P)
    const mod = await load()
    await expect(mod.previewProjectContext(P, service())).resolves.toBeNull()
  })

  it('surfaces a tracker failure rather than showing a stale preview', async () => {
    const mod = await load()
    await expect(
      mod.previewProjectContext(P, service(vi.fn().mockRejectedValue(new Error('offline'))))
    ).rejects.toThrow()
  })
})

describe('ensureHookScript', () => {
  it('writes the script once and reuses the path', async () => {
    const mod = await load()
    const first = await mod.ensureHookScript()
    const second = await mod.ensureHookScript()

    expect(first).toBe(second)
    expect(fs.existsSync(first)).toBe(true)
    expect(fs.readFileSync(first, 'utf8')).toContain('SessionStart')
  })
})

const environmentIn = (worktree: string, state: 'up' | 'down') =>
  ({ worktree, state, egress: 'firewall' }) as never

describe('changedWorktrees', () => {
  it('names a worktree once per change of its environment state', async () => {
    const mod = await load()
    const seen = new Map<string, string>()
    expect(mod.changedWorktrees([environmentIn(projectDir, 'up')], seen)).toEqual([projectDir])
    expect(mod.changedWorktrees([environmentIn(projectDir, 'up')], seen)).toEqual([])
    expect(mod.changedWorktrees([environmentIn(projectDir, 'down')], seen)).toEqual([projectDir])
  })
})

describe('resyncContexts', () => {
  it('rewrites the context of a linked project in a changed worktree, and no other', async () => {
    const mod = await load()
    const get = vi.fn().mockResolvedValue(issue())
    await mod.resyncContexts(['/somewhere/else'], service(get))
    expect(get).not.toHaveBeenCalled()
    await mod.resyncContexts([projectDir], service(get))
    expect(get).toHaveBeenCalledTimes(1)
    expect(fs.existsSync(contextFile())).toBe(true)
  })

  it('matches a worktree given by its real path, as the environment service keys it', async () => {
    const mod = await load()
    const get = vi.fn().mockResolvedValue(issue())
    const link = path.join(makeTempDir('context-sync-link-'), 'worktree')
    fs.symlinkSync(projectDir, link)
    const linked = addProject('linked', link)
    await links.setLink({ projectId: linked, tracker: 'linear', key: 'TAV-43' })
    await mod.resyncContexts([fs.realpathSync.native(projectDir)], service(get))
    expect(get).toHaveBeenCalledTimes(2)
  })
})
