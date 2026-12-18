import { useEffect, useMemo, useState } from 'react'
import { defaultBranchFirst, freeBranches } from '../sidebar/create-project'
import { useIntegrationsStore } from '../../stores/integrations.store'
import { useWorkspaceStore } from '../../stores/workspace.store'
import {
  askBranchName,
  groupTickets,
  defaultWorkspaceId,
  type RunAs,
  type SuggestionReason,
  type TicketGroup,
} from './start-work'
import type { IssueSummary, Workspace } from '../../../../core-shared/src/types/index'

// What the Start work launcher shows: the lists on its left and the facts on its right.

/** What Start does: the one launcher (a prompt, workspace, ticket or branch), or several workspaces. */
export type LauncherMode = 'start' | 'across'

export type LauncherRow =
  | { kind: 'ticket'; issue: IssueSummary }
  | { kind: 'prompt'; text: string }
  /** No ticket: just the session type, in the chosen workspace. */
  | { kind: 'workspace' }
  | { kind: 'branch'; name: string; hasWorktree: boolean }

/** Every open ticket assigned to the person, read once when the launcher opens. */
export function useMyTickets(): IssueSummary[] {
  return useMyTicketList().issues
}

/** The person's open tickets, and whether the read is still in flight. */
export function useMyTicketList(): { issues: IssueSummary[]; loading: boolean } {
  const [list, setList] = useState({ issues: [] as IssueSummary[], loading: true })
  useEffect(() => {
    let current = true
    void useIntegrationsStore
      .getState()
      .listMine()
      .then((result) => current && setList({ issues: result.issues, loading: false }))
    return () => {
      current = false
    }
  }, [])
  return list
}

export interface RepoGit {
  /** The repo's default branch, which a new worktree starts from. */
  base: string | null
  worktreeBranches: string[]
  freeBranchNames: string[]
}

export const NO_GIT: RepoGit = { base: null, worktreeBranches: [], freeBranchNames: [] }

/** The repo's branches and worktrees, read again when the repo changes. */
export function useRepoGit(workspace: Workspace | null): RepoGit {
  const [git, setGit] = useState<RepoGit>(NO_GIT)
  const folderPath = workspace?.folderPath
  useEffect(() => {
    if (folderPath === undefined) return
    let current = true
    void readRepoGit(folderPath).then((read) => current && setGit(read))
    return () => {
      current = false
    }
  }, [folderPath])
  return git
}

async function readRepoGit(folderPath: string): Promise<RepoGit> {
  const repo = await window.electronAPI.git.isRepo(folderPath)
  // No answer shows no branches, as a plain folder does; the launcher reads again each time it opens.
  if ('error' in repo || !repo.isRepo || !repo.root) return NO_GIT
  const [{ branches }, { worktrees }] = await Promise.all([
    window.electronAPI.git.listBranches(repo.root),
    window.electronAPI.git.listWorktrees(repo.root),
  ])
  const local = branches.filter((b) => !b.isRemote)
  return {
    base: defaultBranchFirst(local)[0]?.name ?? null,
    worktreeBranches: worktrees.filter((w) => !w.isMain).map((w) => w.branch),
    freeBranchNames: freeBranches(local, worktrees).map((b) => b.name),
  }
}

/** A pause in typing this long starts asking the agent for a branch name. */
const NAMING_PAUSE_MS = 800

/** The agent's name for a prompt's branch, and whether it is still being asked for. */
export interface AgentBranchName {
  branch: string | null
  naming: boolean
}

/** The branch the agent names for `prompt`, asked for once typing pauses; naming until it answers. */
export function useAgentBranchName(prompt: string, enabled: boolean): AgentBranchName {
  const [answered, setAnswered] = useState<{ prompt: string; branch: string | null } | null>(null)
  useEffect(() => {
    if (!enabled || prompt === '') return
    let current = true
    const timer = setTimeout(() => {
      void askBranchName(prompt).then((branch) => current && setAnswered({ prompt, branch }))
    }, NAMING_PAUSE_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [prompt, enabled])
  if (!enabled || prompt === '') return { branch: null, naming: false }
  const settled = answered?.prompt === prompt
  return { branch: settled ? answered.branch : null, naming: !settled }
}

export interface RowSource {
  query: string
  issues: IssueSummary[]
  git: RepoGit
  runAs: RunAs
}

const promptRow = (text: string): LauncherRow => ({ kind: 'prompt', text })

/** Whether the list starts with the typed prompt: a Terminal has none, so typing only searches. */
export const hasPromptRow = (query: string, runAs: RunAs): boolean =>
  query.trim() !== '' && runAs !== 'terminal'

/** The rows the arrow keys move through, top to bottom: the prompt, the workspace with no ticket,
 * then tickets, then branches. A Terminal has no prompt, so what is typed only searches. */
export function useRows(source: RowSource): { groups: TicketGroup[]; rows: LauncherRow[] } {
  const { query, issues, git, runAs } = source
  return useMemo(() => {
    const text = query.trim()
    const groups = groupTickets(issues, query)
    const tickets = groups.flatMap((g) =>
      g.issues.map((issue) => ({ kind: 'ticket' as const, issue }))
    )
    const typed = hasPromptRow(query, runAs) ? [promptRow(text)] : []
    const workspace: LauncherRow = { kind: 'workspace' }
    return { groups, rows: [...typed, workspace, ...tickets, ...branchChoices(git, text)] }
  }, [query, issues, git, runAs])
}

/** A filter that keeps names holding `text`, ignoring case and surrounding spaces. */
export const holdsText =
  (text: string) =>
  (name: string): boolean =>
    name.toLowerCase().includes(text.trim().toLowerCase())

function branchChoices(git: RepoGit, text: string): LauncherRow[] {
  const matches = holdsText(text)
  return [
    ...git.worktreeBranches
      .filter(matches)
      .map((name) => ({ kind: 'branch' as const, name, hasWorktree: true })),
    ...git.freeBranchNames
      .filter(matches)
      .map((name) => ({ kind: 'branch' as const, name, hasWorktree: false })),
  ]
}

/** The picker's choice of no workspace: a global run, offered for a typed prompt only. */
export const GLOBAL_CHOICE = 'global'

export type ChosenRepo = {
  workspace: Workspace | null
  reason: 'picked' | SuggestionReason
  /** True when the person picked Global: the work belongs to no workspace. */
  global: boolean
}

/** The repo the work goes to: the person's pick, else the best guess for the selected ticket. */
export function useChosenRepo(
  selected: LauncherRow | undefined,
  pickedId: string | null
): ChosenRepo {
  const workspaces = useWorkspaceStore((s) => s.workspaces)
  if (pickedId === GLOBAL_CHOICE) return { workspace: null, reason: 'picked', global: true }
  const issue = selected?.kind === 'ticket' ? selected.issue : null
  const suggestion = defaultWorkspaceId(issue)
  const id = pickedId ?? suggestion.id
  const reason = pickedId === null ? suggestion.reason : 'picked'
  return { workspace: workspaces.find((w) => w.id === id) ?? null, reason, global: false }
}
