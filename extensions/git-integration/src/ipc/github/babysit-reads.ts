import type { BabysitReads } from '../../home/babysit-runner.js'
import type { BabysitFacts } from '../../home/babysit.js'
import { CHECKS_FIELDS, checksOf, type RawContext } from '../../github/dashboard-checks.js'
import { mergeStateOf } from '../../github/dashboard-search.js'
import { runGit } from '../../shell/run-git.js'
import type { GithubContext } from './context.js'
import { jobLogOf } from './pr-watch-reads.js'

const BABYSIT_QUERY = `query($o:String!,$r:String!,$b:String!){repository(owner:$o,name:$r){pullRequests(headRefName:$b,first:1,orderBy:{field:CREATED_AT,direction:DESC}){nodes{
  number state isDraft mergeStateStatus reviewDecision repository { nameWithOwner }
  ${CHECKS_FIELDS}
  reviewThreads(first: 100) { nodes { isResolved path line comments(first: 1) { nodes { author { login } body } } } }
  comments(last: 100) { nodes { author { login } body createdAt } }
  reviews(last: 100) { nodes { author { login } body submittedAt } }
}}}}`

interface RawAuthored {
  author: { login: string } | null
  body: string
}

interface RawBabysitPr {
  number: number
  state: string
  isDraft: boolean
  mergeStateStatus: string
  reviewDecision: string | null
  repository: { nameWithOwner: string }
  latestChecks: {
    nodes: Array<{ commit: { statusCheckRollup: { contexts: { nodes: RawContext[] } } | null } }>
  }
  reviewThreads: {
    nodes: Array<{
      isResolved: boolean
      path: string
      line: number | null
      comments: { nodes: RawAuthored[] }
    }>
  }
  comments: { nodes: Array<RawAuthored & { createdAt: string }> }
  reviews: { nodes: Array<RawAuthored & { submittedAt: string }> }
}

interface RawBabysitResponse {
  data?: { repository?: { pullRequests?: { nodes?: RawBabysitPr[] } } }
}

/** What babysit reads, over the same gh calls the dashboard and the review view make. */
export function babysitReads(ctx: GithubContext): BabysitReads {
  return {
    viewer: () => ctx.viewer(ctx.noCheckoutCwd),
    pullRequestIn: (cwd) => pullRequestIn(ctx, cwd),
    failedLog: (cwd, check) => jobLogOf(ctx, cwd, check),
  }
}

/** The newest pull request from the branch checked out in `cwd`, open or not. */
async function pullRequestIn(ctx: GithubContext, cwd: string): Promise<BabysitFacts | null> {
  const branch = (await runGit(cwd, ['branch', '--show-current'])).trim()
  if (!branch) return null
  const { owner, repo } = await ctx.ownerAndName(cwd)
  const raw = await ctx.api(cwd, {
    path: 'graphql',
    fields: { query: BABYSIT_QUERY, o: owner, r: repo, b: branch },
  })
  const node = (JSON.parse(raw) as RawBabysitResponse).data?.repository?.pullRequests?.nodes?.[0]
  return node ? factsOf(node) : null
}

const authorOf = (item: RawAuthored) => item.author?.login ?? ''

function factsOf(node: RawBabysitPr): BabysitFacts {
  const contexts = node.latestChecks.nodes.at(-1)?.commit.statusCheckRollup?.contexts.nodes
  return {
    repo: node.repository.nameWithOwner,
    number: node.number,
    state: node.state.toLowerCase() as BabysitFacts['state'],
    isDraft: node.isDraft,
    mergeStateStatus: mergeStateOf(node.mergeStateStatus),
    changesRequested: node.reviewDecision === 'CHANGES_REQUESTED',
    checks: checksOf(contexts),
    threads: threadsOf(node),
    comments: commentsOf(node),
  }
}

function threadsOf(node: RawBabysitPr): BabysitFacts['threads'] {
  return node.reviewThreads.nodes
    .filter((thread) => !thread.isResolved)
    .map((thread) => {
      const first = thread.comments.nodes[0]
      const said = first ? { author: authorOf(first), body: first.body } : { author: '', body: '' }
      return { path: thread.path, line: thread.line, ...said }
    })
}

/** Conversation comments and review bodies; a review with no body is only its decision. */
function commentsOf(node: RawBabysitPr): BabysitFacts['comments'] {
  const said = (c: RawAuthored, createdAt: string) => ({
    author: authorOf(c),
    body: c.body,
    createdAt,
  })
  return [
    ...node.comments.nodes.map((c) => said(c, c.createdAt)),
    ...node.reviews.nodes.filter((r) => r.body !== '').map((r) => said(r, r.submittedAt)),
  ]
}
