import { z } from 'zod'

// The closed sets the agent is shown in its prompt, rendered from these
// constants so the prompt and the parser can never disagree.
export const FINDING_SEVERITIES = ['must-fix', 'suggestion', 'nit', 'question'] as const
const AGENT_SCOPES = ['lines', 'hunk', 'file', 'chapter', 'pr'] as const
export const AGENT_REQUESTS = ['review', 'explain', 'ask'] as const

export const AgentScopeSchema = z.object({
  kind: z.enum(AGENT_SCOPES),
  path: z.string().nullable(),
  startLine: z.number().nullable(),
  endLine: z.number().nullable(),
  side: z.enum(['LEFT', 'RIGHT']).nullable(),
  /** The chapter's name, when kind is 'chapter'. */
  chapter: z.string().nullable(),
})

/** A chapter paragraph for PR scope: what changed, then what it affects. */
const WalkthroughEntrySchema = z.object({
  chapter: z.string(),
  text: z.string(),
})

/** What the agent itself returns, before ids and bookkeeping are added. */
export const AgentOutputSchema = z.object({
  summary: z.string(),
  findings: z.array(
    z.object({
      severity: z.enum(FINDING_SEVERITIES),
      path: z.string(),
      startLine: z.number(),
      endLine: z.number(),
      side: z.enum(['LEFT', 'RIGHT']).optional(),
      title: z.string(),
      body: z.string(),
      suggestedCode: z.string().nullable().optional(),
    })
  ),
  walkthrough: z.array(WalkthroughEntrySchema).optional(),
})

export type FindingSeverity = (typeof FINDING_SEVERITIES)[number]

export interface AgentFinding {
  id: string
  severity: FindingSeverity
  path: string
  startLine: number
  endLine: number
  side: 'LEFT' | 'RIGHT'
  title: string
  body: string
  suggestedCode: string | null
  dismissed: boolean
}

export type AgentScope = z.infer<typeof AgentScopeSchema>

export interface AgentRun {
  id: string
  repoRoot: string
  prNumber: number
  headSHA: string
  sessionId: string
  scope: AgentScope
  request: (typeof AGENT_REQUESTS)[number]
  question: string | null
  status: 'running' | 'done' | 'failed' | 'cancelled'
  startedAt: string
  finishedAt: string | null
  /** Last tool activity, e.g. "Read pr-review-service.ts", for the running state. */
  activity: string[]
  summary: string | null
  findings: AgentFinding[]
  walkthrough: z.infer<typeof WalkthroughEntrySchema>[]
  error: string | null
}

export type AgentOutput = z.infer<typeof AgentOutputSchema>

/** What Summarize can summarize on the PR overview. */
export const SUMMARY_KINDS = ['description', 'discussion'] as const

export type SummaryKind = (typeof SUMMARY_KINDS)[number]

/** What the agent returns for a summary. */
export const SummaryOutputSchema = z.object({ summary: z.string() })

/** review-agent:summarize's answer: the summary, or why there is none, in plain words. */
export type SummaryResult = { summary: string } | { error: string }

/** What the agent returns when it drafts a commit and its pull request from the staged diff. */
export const DraftOutputSchema = z.object({
  branch: z.string().trim().min(1),
  commitMessage: z.string().trim().min(1),
  title: z.string().trim().min(1),
  body: z.string(),
})

export type ChangeDraft = z.infer<typeof DraftOutputSchema>

/** review-agent:draft-change's answer: the draft, or why there is none, in plain words. */
export type DraftResult = { draft: ChangeDraft } | { error: string }

/** One section of a large pull request the guide explains: its id, whether it is core or supporting,
 *  and its files. */
export const GuideSectionSchema = z.object({
  id: z.string().min(1),
  role: z.enum(['core', 'supporting']),
  paths: z.array(z.string()),
})

export type GuideSection = z.infer<typeof GuideSectionSchema>

/** What the agent returns for a guide: a short why per section. */
export const GuideOutputSchema = z.object({
  sections: z.array(z.object({ id: z.string(), why: z.string() })),
})

/** A section's why; null when the agent gave none for it. */
export interface GuideSectionWhy {
  id: string
  why: string | null
}

/** review-agent:guide's answer: the guide, `off` when the setting is false, or why there is none. */
export type GuideResult =
  { guide: { headSHA: string; sections: GuideSectionWhy[] } } | { off: true } | { error: string }

/** review-agent:settings' answer: the default model, and whether the agent writes the guide text. */
export interface ReviewAgentSettings {
  model: string
  guideText: boolean
}
