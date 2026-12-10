import { z } from 'zod'

// ─── Check signal ─────────────────────────────────────────────────────────────

const SignalValueSchema = z.enum(['pass', 'warn', 'fail', 'unknown'])

// ─── Changed file ─────────────────────────────────────────────────────────────

/** What a changed file is for, which decides the chapter it is read in. */
const FileRoleSchema = z.enum(['core', 'supporting', 'test', 'docs', 'generated'])

/** @internal */
const PrChangedFileSchema = z.object({
  path: z.string(),
  oldPath: z.string().optional(),
  changeType: z.enum(['added', 'modified', 'deleted', 'renamed']),
  additions: z.number(),
  deletions: z.number(),
  isBinary: z.boolean(),
  whyHere: z.string(),
  /** Commits touching the file in the last 90 days; null until measured. */
  churn90d: z.number().nullable().default(null),
  /** Files that use, and files that also define, the widest definition the PR changes here; null
   *  until measured or when the PR changes no definition here. */
  blastRadius: z.object({ usedIn: z.number(), alsoDefinedIn: z.number() }).nullable().default(null),
  /** Hunks of the patch that change more than formatting. */
  hunkCount: z.number().default(0),
  /** Older payloads carry no role; they read as core. */
  role: FileRoleSchema.default('core'),
})

// ─── Chapter ──────────────────────────────────────────────────────────────────

/** @internal */
const ChapterSchema = z.object({
  id: z.string(),
  name: z.string(),
  files: z.array(PrChangedFileSchema),
  status: z.enum(['not-started', 'in-progress', 'complete']),
  /** One line on what the chapter changes, e.g. "Changes markViewed and viewAll". */
  summary: z.string().optional(),
  /** The role of every file in the chapter; older payloads read as core. */
  role: FileRoleSchema.default('core'),
})

// ─── Individual status check ──────────────────────────────────────────────────

const StatusCheckStateSchema = z.enum(['pass', 'fail', 'pending', 'skipped', 'unknown'])

const StatusCheckSchema = z.object({
  name: z.string(),
  state: StatusCheckStateSchema,
  url: z.string().optional(),
})

// ─── PR approval ─────────────────────────────────────────────────────────────

const PrApprovalSchema = z.object({
  author: z.string(),
  authorAvatarUrl: z.string(),
  submittedAt: z.string(),
})

// ─── Issue references ─────────────────────────────────────────────────────────

const IssueRefSchema = z.object({
  type: z.enum(['github', 'linear', 'jira']),
  ref: z.string(),
  url: z.string().optional(),
  /**
   * Filled in from the application's tracker connection when there is one
   * (ExtensionAPI v2.2.0). A bare key tells a reviewer nothing; the title and
   * state are the reason the reference is worth showing at all.
   */
  title: z.string().optional(),
  state: z.string().optional(),
})

// ─── DRY violations ───────────────────────────────────────────────────────────

const DryViolationSchema = z.object({
  files: z.array(z.string()),
  fingerprint: z.string(),
  lineCount: z.number(),
})

// ─── Reading order (R3) ─────────────────────────────────────────────────────────

const SymbolUseSchema = z.object({
  symbol: z.string(),
  /** 1-based step that defines it, when a file in this PR defines it. */
  definedInStep: z.number().nullable(),
  definedInPath: z.string().nullable(),
})

const ReadingStepSchema = z.object({
  step: z.number(),
  path: z.string(),
  /** The main symbol this step changes, shown after the file name. */
  symbol: z.string().nullable(),
  /** One line saying why it sits here, e.g. "Uses RiskScore (step 1)". */
  reason: z.string(),
  uses: z.array(SymbolUseSchema),
})

// ─── Moved blocks (S4) ────────────────────────────────────────────────────────

const MovedBlockSchema = z.object({
  fromPath: z.string(),
  fromLine: z.number(),
  toPath: z.string(),
  toLine: z.number(),
  lineCount: z.number(),
  symbol: z.string().nullable(),
})

/** A hunk of a same-shape group: where it is, the new line it starts at, and its literals. */
const SameShapeHunkSchema = z.object({
  path: z.string(),
  hunkIndex: z.number(),
  line: z.number(),
  maskedValues: z.array(z.string()),
})

/** Hunks whose changes match once literals are masked; each of `rest` folds under `first`. */
const SameShapeGroupSchema = z.object({
  first: SameShapeHunkSchema,
  rest: z.array(SameShapeHunkSchema),
})

// ─── Insights (R4) ────────────────────────────────────────────────────────────

const InsightSourceSchema = z.string()

const FunctionComplexitySchema = z.object({
  path: z.string(),
  name: z.string(),
  /** New-side line of the function's declaration, when it is in the diff. */
  line: z.number().nullable(),
  branchDelta: z.number(),
})

const PrInsightsSchema = z.object({
  complexity: z.object({
    branchDelta: z.number(),
    functions: z.array(FunctionComplexitySchema),
    source: InsightSourceSchema,
  }),
  health: z.object({
    flags: z.array(z.object({ kind: z.string(), label: z.string(), path: z.string() })),
    source: InsightSourceSchema,
  }),
  understandability: z.object({
    level: z.enum(['easy', 'moderate', 'hard']),
    linesToRead: z.number(),
    newExports: z.number(),
    longestChain: z.number(),
    crossChapterRefs: z.number(),
    source: InsightSourceSchema,
  }),
})

// ─── PR review detail ─────────────────────────────────────────────────────────

export const PrReviewDetailSchema = z.object({
  number: z.number(),
  title: z.string(),
  body: z.string(),
  author: z.string(),
  authorAvatarUrl: z.string(),
  openedAt: z.string(),
  headRefName: z.string(),
  baseRefName: z.string(),
  headSHA: z.string(),
  /** GraphQL node id; lets viewed-file mutations skip the lookup. */
  nodeId: z.string().optional(),
  isDraft: z.boolean().default(false),
  /** Absent means open. */
  state: z.enum(['open', 'closed', 'merged']).optional(),
  mergeStateStatus: z.enum(['behind', 'dirty', 'clean', 'unknown']).default('unknown'),
  ciStatus: z.enum(['passing', 'failing', 'pending', 'none']),
  lintStatus: SignalValueSchema.default('unknown'),
  statusChecks: z.array(StatusCheckSchema).default([]),
  approvals: z.array(PrApprovalSchema).default([]),
  requestedReviewers: z.array(z.string()).default([]),
  assigneeLogins: z.array(z.string()).default([]),
  chapters: z.array(ChapterSchema),
  issueRefs: z.array(IssueRefSchema).default([]),
  dryViolations: z.array(DryViolationSchema).default([]),
  readingOrder: z.array(ReadingStepSchema).default([]),
  movedBlocks: z.array(MovedBlockSchema).default([]),
  sameShape: z.array(SameShapeGroupSchema).default([]),
  insights: PrInsightsSchema.nullable().default(null),
  /** Changed files the viewer owns, by base-branch CODEOWNERS, directly or through a team. */
  ownedPaths: z.array(z.string()).default([]),
})

// ─── Review queue PR (lightweight summary) ────────────────────────────────────

export const ReviewQueuePRSchema = z.object({
  number: z.number(),
  title: z.string(),
  author: z.string(),
  authorAvatarUrl: z.string(),
  openedAt: z.string(),
  headRefName: z.string(),
  baseRefName: z.string(),
  state: z.enum(['open', 'closed', 'merged']).default('open'),
  isDraft: z.boolean(),
  ciStatus: z.enum(['passing', 'failing', 'pending', 'none']),
  fileCount: z.number(),
  additions: z.number(),
  deletions: z.number(),
  sessionStatus: z.enum(['not-started', 'in-progress', 'paused']),
  viewedFileCount: z.number().default(0),
  approvalCount: z.number().default(0),
  approvedBy: z.array(z.string()).default([]),
  requestedReviewers: z.array(z.string()).default([]),
  assigneeLogins: z.array(z.string()).default([]),
  resumeChapter: z.number().optional(),
  resumeChapterTotal: z.number().optional(),
  mergeStateStatus: z.enum(['behind', 'dirty', 'clean', 'unknown']).default('unknown'),
})

// ─── Review dashboard (R1) ─────────────────────────────────────────────────────

const DashboardSectionSchema = z.enum(['re-review', 'requested', 'team', 'mine', 'involved'])

/** One check on a pull request's latest commit. */
const DashboardCheckSchema = z.object({
  name: z.string(),
  state: z.enum(['passed', 'failed', 'running']),
  detailsUrl: z.string().optional(),
  completedAt: z.string().optional(),
})

export type DashboardCheck = z.infer<typeof DashboardCheckSchema>

export const DashboardPRSchema = z.object({
  /** owner/name */
  repo: z.string(),
  /** Local checkout whose origin is this repo, when there is one. */
  localRepoRoot: z.string().nullable(),
  /** The source branch, for Home to join this pull request to the rest of its work. */
  headRefName: z.string().optional(),
  /** Mine only: the latest commit's checks. */
  checks: z.array(DashboardCheckSchema).optional(),
  /** Mine only: `dirty` when the branch conflicts with its base. */
  mergeStateStatus: z.enum(['behind', 'dirty', 'clean', 'unknown']).optional(),
  /** Requested and re-review only: when the review was requested. */
  reviewRequestedAt: z.string().optional(),
  section: DashboardSectionSchema,
  number: z.number(),
  title: z.string(),
  url: z.string(),
  author: z.string(),
  isDraft: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  additions: z.number(),
  deletions: z.number(),
  fileCount: z.number(),
  ciStatus: z.enum(['passing', 'failing', 'pending', 'none']),
  reviewDecision: z.enum(['approved', 'changes-requested', 'review-required', 'none']),
  unresolvedThreads: z.number(),
  /** Re-review only: commits after your latest review. */
  commitsSinceMyReview: z.number(),
  /** Whether the viewer has reviewed this pull request before. */
  reviewedByMe: z.boolean().default(false),
  reviewerCount: z.number(),
  sessionStatus: z.enum(['not-started', 'in-progress', 'paused']).default('not-started'),
  viewedFileCount: z.number().default(0),
})

// ─── PR issue (conversation) comments ────────────────────────────────────────

export interface IssueComment {
  id: number
  author: string
  authorAvatarUrl: string
  body: string
  createdAt: string
  updatedAt: string
}

// ─── Inline comments ─────────────────────────────────────────────────────────

/** @internal */
const InlineCommentSchema = z.object({
  id: z.number(),
  author: z.string(),
  authorAvatarUrl: z.string(),
  body: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  path: z.string(),
  line: z.number(),
  startLine: z.number().nullable(),
  side: z.enum(['LEFT', 'RIGHT']),
  diffHunk: z.string(),
  outdated: z.boolean(),
  threadId: z.string(),
  isReply: z.boolean(),
  parentId: z.number().nullable(),
})

/** @internal */
export const ThreadSchema = z.object({
  id: z.string(),
  path: z.string(),
  line: z.number(),
  startLine: z.number().nullable(),
  side: z.enum(['LEFT', 'RIGHT']),
  outdated: z.boolean(),
  comments: z.array(InlineCommentSchema),
  collapsed: z.boolean(),
  resolved: z.boolean().default(false),
})

// ─── Draft comments (S5) ─────────────────────────────────────────

const DraftCommentSchema = z.object({
  id: z.string(),
  path: z.string(),
  line: z.number(),
  startLine: z.number().nullable(),
  side: z.enum(['LEFT', 'RIGHT']),
  body: z.string(),
  /** Set when the draft started from an agent finding. */
  fromFindingId: z.string().nullable().default(null),
})

// ─── Review session (persisted to electron-store) ────────────────────────────
// viewedFiles is serialised as string[] to survive JSON round-trip;
// the store converts it to/from Set<string>.

export const ReviewSessionSchema = z.object({
  repoRoot: z.string(),
  prNumber: z.number(),
  headSHA: z.string(),
  currentChapterId: z.string().nullable(),
  currentFilePath: z.string().nullable(),
  viewedFiles: z.array(z.string()),
  fileOrderOverrides: z.record(z.string(), z.array(z.string())),
  scrollPosition: z.number().nullable(),
  pausedAt: z.string().nullable(),
  lastAccessedAt: z.string(),
  /** v2: head SHA each file was marked viewed at (S1). */
  viewedAt: z.record(z.string(), z.string()).default({}),
  /** Hunk headers marked viewed, per file path; they collapse to their header. */
  viewedHunks: z.record(z.string(), z.array(z.string())).default({}),
  /** v2: draft comments, sent together on submit (S5). */
  drafts: z.array(DraftCommentSchema).default([]),
})

// ─── Type exports ─────────────────────────────────────────────────────────────

/** One pull request at one head commit, in one repository: what a review is kept against. */
export interface PrHead {
  repoRoot: string
  prNumber: number
  headSHA: string
}

export type FileRole = z.infer<typeof FileRoleSchema>
export type PrChangedFile = z.infer<typeof PrChangedFileSchema>
export type Chapter = z.infer<typeof ChapterSchema>
export type PrReviewDetail = z.infer<typeof PrReviewDetailSchema>
export type ReviewQueuePR = z.infer<typeof ReviewQueuePRSchema>
export type StatusCheck = z.infer<typeof StatusCheckSchema>
export type InlineComment = z.infer<typeof InlineCommentSchema>
export type Thread = z.infer<typeof ThreadSchema>
export type ReviewSession = z.infer<typeof ReviewSessionSchema>
export type IssueRef = z.infer<typeof IssueRefSchema>
export type DryViolation = z.infer<typeof DryViolationSchema>
export type SymbolUse = z.infer<typeof SymbolUseSchema>
export type ReadingStep = z.infer<typeof ReadingStepSchema>
export type MovedBlock = z.infer<typeof MovedBlockSchema>
export type SameShapeHunk = z.infer<typeof SameShapeHunkSchema>
export type SameShapeGroup = z.infer<typeof SameShapeGroupSchema>
export type FunctionComplexity = z.infer<typeof FunctionComplexitySchema>
export type PrInsights = z.infer<typeof PrInsightsSchema>
export type DashboardSection = z.infer<typeof DashboardSectionSchema>
export type DashboardPR = z.infer<typeof DashboardPRSchema>
export type DraftComment = z.infer<typeof DraftCommentSchema>
