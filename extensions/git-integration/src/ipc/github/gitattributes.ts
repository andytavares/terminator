import type { GithubContext } from './context.js'

/** The root .gitattributes at the PR head, or '' when it has none or cannot be read: the roles of
 *  the changed files fall back to path patterns, and the PR still loads. */
export async function gitattributesOf(
  ctx: GithubContext,
  at: { repoRoot: string; repoPath: string; headRefOid: string }
): Promise<string> {
  try {
    return await ctx.api(at.repoRoot, {
      path: `${at.repoPath}/contents/.gitattributes`,
      // gh sends a POST once it has fields, unless told to GET.
      method: 'GET',
      fields: { ref: at.headRefOid },
      accept: 'application/vnd.github.raw+json',
    })
  } catch {
    return ''
  }
}
