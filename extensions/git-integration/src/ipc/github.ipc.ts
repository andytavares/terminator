import type { GithubAccess } from '../github/gh-cli.js'
import { withTiming, type RegisterFn } from './register.js'
import { githubContext, type GithubHandlerOptions } from './github/context.js'
import { prQueueChannels } from './github/pr-queue.js'
import { prDetailChannels } from './github/pr-detail.js'
import { prActionChannels } from './github/pr-actions.js'
import { prFileChannels } from './github/pr-files.js'
import { prCommentChannels } from './github/pr-comments.js'
import { reviewSessionChannels } from './github/sessions.js'
import { dashboardChannels, runDashboardSearch, runMergedSearch } from './github/dashboard.js'
import { contributionsChannels } from './github/contributions.js'
import { viewedChannels } from './github/viewed.js'
import { babysitReads } from './github/babysit-reads.js'
import type { BabysitReads } from '../home/babysit-runner.js'
import type { PatchesFor } from './review-guide.ipc.js'

export type { GithubHandlerOptions } from './github/context.js'

/** The patches of a pull request's last detail fetch, when it was fetched at that head. */
function rememberedPatches(ctx: ReturnType<typeof githubContext>): PatchesFor {
  return (repoRoot, prNumber, headSHA) => {
    const remembered = ctx.prPatches.get(`${repoRoot}#${prNumber}`)
    return remembered?.headSHA === headSHA ? remembered.patches : null
  }
}

/** What `registerGithubHandlers` hands back for the rest of the extension. */
interface GithubHandlers {
  refreshDashboard: () => Promise<unknown>
  refreshMerged: () => Promise<unknown>
  babysitReads: BabysitReads
  patchesFor: PatchesFor
}

/** Registers every github:* channel. Each registration has its own caches (the repository owner and
 *  name, the viewer's login, merge bases, the accessible repositories). */
export function registerGithubHandlers(
  registerRaw: RegisterFn,
  access: GithubAccess,
  options: GithubHandlerOptions = {}
): GithubHandlers {
  const register = withTiming(registerRaw)
  const ctx = githubContext(access, options)
  const channels = [
    ...prActionChannels(ctx),
    ...prQueueChannels(ctx),
    ...prDetailChannels(ctx),
    ...prFileChannels(ctx),
    ...prCommentChannels(ctx),
    ...reviewSessionChannels(ctx),
    ...dashboardChannels(ctx),
    ...contributionsChannels(ctx),
    ...viewedChannels(ctx),
  ]
  for (const spec of channels) register(spec)
  return {
    refreshDashboard: () => runDashboardSearch(ctx),
    refreshMerged: () => runMergedSearch(ctx),
    babysitReads: babysitReads(ctx),
    patchesFor: rememberedPatches(ctx),
  }
}
