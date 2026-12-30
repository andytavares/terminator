/**
 * ElectronAPI — the `window.electronAPI` interface available inside extension webviews.
 * This is the renderer-side (webview / browser context) API surface.
 */

import type { SettingsChange } from './api'

export type NotificationTarget = 'system' | 'center' | 'toast'

export interface SerializedNotification {
  id: string
  type: 'info' | 'success' | 'warning' | 'error'
  title: string
  message?: string
  timestamp: number
  source?: string
  actions?: Array<{ id: string; label: string }>
  targets: NotificationTarget[]
}

export interface ElectronAPI {
  terminal: {
    create(payload: unknown): Promise<{ sessionId: string } | { error: string }>
    close(sessionId: string): Promise<{ success: boolean }>
    input(sessionId: string, data: string): void
    listSessions(): Promise<
      Array<{ sessionId: string; projectId: string; tabTitle: string; type: string }>
    >
    resize(sessionId: string, cols: number, rows: number): void
    closeAll(): Promise<{ terminatedCount: number }>
    cleanupOrphans(): Promise<{ cleanedCount: number }>
    onProcessExit(handler: (sessionId: string, exitCode: number) => void): () => void
  }
  workspace: {
    list(): Promise<{ workspaces: Array<{ id: string; name: string; folderPath: string }> }>
    create(payload: unknown): Promise<{ workspace: unknown } | { error: string }>
    update(payload: unknown): Promise<{ workspace: unknown } | { error: string }>
    delete(id: string): Promise<{
      success: boolean
      /** Worktree folders git refused to remove; the workspace's records are gone either way. */
      worktreesKept?: Array<{ path: string; reason: string }>
    }>
    reorder(ids: string[]): Promise<{ success: boolean }>
    /** What the operator has focused in the main window. */
    getActive(): Promise<{
      workspaceId: string | null
      projectId: string | null
      repoRoot: string | null
    }>
  }
  project: {
    list(workspaceId: string): Promise<{ projects: Array<{ id: string; name: string }> }>
    create(payload: unknown): Promise<{ project: unknown } | { error: string }>
    delete(id: string): Promise<{
      success: boolean
      /** The worktree folder git refused to remove; the project's record is gone either way. */
      worktreeKept?: { path: string; reason: string }
    }>
    updateBranch(id: string, gitBranch: string): Promise<{ project: unknown } | { error: string }>
    rename(id: string, name: string): Promise<{ project: unknown } | { error: string }>
    reorder(workspaceId: string, ids: string[]): Promise<{ success: boolean }>
  }
  git: {
    /** `error` when git could not answer (it timed out or did not run), which is not the same as
     * `isRepo: false`: that is git saying the folder is not a repository. */
    isRepo(path: string): Promise<{ isRepo: boolean; root?: string } | { error: string }>
    currentBranch(path: string): Promise<{ branch: string } | { error: string }>
    listBranches(
      path: string
    ): Promise<{ branches: Array<{ name: string; isCurrent: boolean; isRemote: boolean }> }>
    checkout(path: string, branch: string): Promise<{ success: true } | { error: string }>
    createBranch(path: string, branch: string): Promise<{ success: true } | { error: string }>
    deleteBranch(path: string, branch: string): Promise<{ success: true } | { error: string }>
    suggestWorktreePath(
      repoRoot: string,
      branch: string,
      baseDir?: string
    ): Promise<{ path: string }>
    createWorktree(payload: unknown): Promise<{ success: true } | { error: string }>
    removeWorktree(
      repoRoot: string,
      worktreePath: string
    ): Promise<{ success: true } | { error: string }>
    listWorktrees(path: string): Promise<{
      worktrees: Array<{ path: string; branch?: string; detached?: boolean; prunable?: boolean }>
    }>
  }
  shell: {
    exec(options: {
      command: 'git' | 'gh'
      args: string[]
      cwd: string
      timeoutMs?: number
      workspaceRoot?: string
    }): Promise<
      { exitCode: number; stdout: string; stderr: string; timedOut: boolean } | { error: string }
    >
    openPath(filePath: string): Promise<{ ok: true } | { error: string }>
    openExternal(url: string): Promise<{ ok: true } | { error: string }>
  }
  fs: {
    /** Adds a watch of `projectRoot` and what is under it, for this view only; it ends with
     * `watchStop` or with the view. Read what you show after this resolves. The remote browser
     * client answers `{ error: 'WATCH_UNAVAILABLE' }`. See EXTENSION-DEVELOPMENT.md. */
    watchStart(projectRoot: string): Promise<{ ok: true } | { error: string }>
    /** Ends every watch this view started. Other views' watches are not touched. */
    watchStop(): Promise<{ ok: true }>
    /** Called once per burst of changes under a root this view watches. `filename` is the one
     * path that changed, from the root, or null when several did. */
    onChanged(
      handler: (event: { projectRoot: string; eventType: string; filename: string | null }) => void
    ): () => void
    readFile(filePath: string): Promise<{ content: string } | { error: string }>
  }
  settings: {
    getGlobal(): Promise<{ settings: unknown }>
    updateGlobal(patch: unknown): Promise<{ settings: unknown }>
    getWorkspace(workspaceId: string): Promise<{ settings: unknown }>
    updateWorkspace(workspaceId: string, patch: unknown): Promise<{ settings: unknown }>
  }
  dialog: {
    openDirectory(): Promise<{ filePath: string } | { cancelled: true }>
  }
  extension: {
    list(): Promise<{ extensions: Array<{ id: string; name: string; status: string }> }>
    install(directoryPath: string): Promise<{ extension: unknown } | { error: string }>
    toggle(id: string, enabled: boolean): Promise<{ extension: unknown } | { error: string }>
    uninstall(id: string): Promise<{ ok: true } | { error: string }>
    reload(id: string): Promise<{ extension: unknown } | { error: string }>
    getSettingsSchemas(): Promise<{ schemas: unknown[] }>
    getSettingsValues(): Promise<{ values: Record<string, unknown> }>
    updateSetting(key: string, value: unknown): Promise<{ ok: true }>
    /** Called after any extension setting changes; re-read with `getSettingsValues`.
     * `change.workspaceId` names the workspace whose own value changed, null for a global value
     * (since 5.0.0). */
    onSettingsChanged(handler: (change: SettingsChange) => void): () => void
    getCommands(): Promise<{
      commands: Array<{
        key: string
        id: string
        label: string
        description?: string
        shortcut?: string
        category?: string
        extensionId: string
        mnemonic?: string
        requires?: 'repo' | 'session'
        destructive?: boolean
      }>
    }>
    executeCommand(
      key: string,
      ctx: { projectId: string | null; sessionId: string | null; repoRoot: string | null }
    ): void
    /**
     * Run another extension's command by its full id, with arguments the
     * command declared (v2.7.0, ADR-083). `reason` is 'not-registered' when the
     * command does not exist or its extension is disabled, so the caller can
     * fall back; 'invalid-args: …' and 'failed: …' otherwise.
     */
    runCommand(
      key: string,
      args?: unknown
    ): Promise<{ ok: true; result?: unknown } | { ok: false; reason: string }>
    /** Whether a command is registered, by full id: `<extensionId>.command.<id>`. */
    hasCommand(key: string): Promise<boolean>
  }
  extensionEvents: {
    onTogglePanel(handler: (panelId: string) => void): () => void
    onMenuOpenSettings(handler: () => void): () => void
    notifyPanelState(panelId: string, open: boolean): void
    onExtensionRendererReload(handler: (id: string) => void): () => void
  }
  app: {
    getInfo(): Promise<{
      appName: string
      version: string
      electronVersion: string
      nodeVersion: string
      chromeVersion: string
      platform: string
    }>
  }
  notifications: {
    create(payload: {
      type: 'info' | 'success' | 'warning' | 'error'
      title: string
      message?: string
      source?: string
      key: string
      targets?: NotificationTarget[]
    }): Promise<{ id: string } | { error: string }>
    list(): Promise<SerializedNotification[]>
    dismiss(id: string): Promise<{ ok: true } | { error: string }>
    triggerAction(notifId: string, actionId: string): Promise<{ ok: true } | { error: string }>
    onPush(handler: (n: SerializedNotification) => void): () => void
  }
  metrics: {
    getSystem(): Promise<{ data: unknown } | { error: string }>
    getProcesses(pids: number[]): Promise<{ data: unknown[] } | { error: string }>
    getPids(
      sessionIds: string[]
    ): Promise<{ data: Array<{ sessionId: string; pid: number }> } | { error: string }>
  }
  db: {
    health(): Promise<{ ok: boolean; message?: string }>
  }
  logger: {
    write(level: string, namespace: string, message: string): void
  }
  usage: {
    /** Counts one use of an id from this extension's `contributes.usage`. The core adds the
     * extension id; an undeclared id is dropped and logged. Since 6.1.0. */
    record(feature: string, outcome?: { failed?: boolean }): void
  }
  extensionBridge: {
    invoke(channel: string, payload?: unknown): Promise<unknown>
    on(channel: string, handler: (data: unknown) => void): () => void
  }
}

declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}
