import { createHash } from 'node:crypto'
import { z } from 'zod'
import { defineChannel, type ChannelSpec } from '@terminator/extension-sdk'
import { namedStore } from '../storage-directory.js'
import { GuideSectionSchema, type GuideResult } from '../schemas/review-agent.schema.js'
import type { GuideAnswer, GuideAskSection, RunGuideInput } from '../review/guide-agent.js'
import { RepoRoot } from './repo-root.js'
import { VALIDATION_ERROR, errorEnvelope } from './register.js'

/** The patches the last detail fetch of the pull request returned, or null for another head or none. */
export type PatchesFor = (
  repoRoot: string,
  prNumber: number,
  headSHA: string
) => Map<string, string | undefined> | null

/** What the guide channel needs from its registration. */
export interface GuideContext {
  guideTextOn: () => boolean
  patchesFor: PatchesFor
  /** Asks the agent about these sections, and keeps the run cancellable until it ends. */
  ask: (asked: Pick<RunGuideInput, 'prNumber' | 'sections'>) => Promise<GuideAnswer>
  /** repoRoot:::prNumber:::headSHA -> the guide being written for it */
  inFlight: Map<string, Promise<GuideResult>>
}

const GuidePayload = z.object({
  repoRoot: RepoRoot,
  prNumber: z.number(),
  headSHA: z.string().min(1),
  sections: z.array(GuideSectionSchema).min(1),
})

type GuideInput = z.infer<typeof GuidePayload>

interface StoredSection {
  id: string
  paths: string[]
  patchHash: string
  why: string | null
}

interface StoredGuide {
  headSHA: string
  sections: StoredSection[]
}

/** A requested section with the hash of its files and patches, which says whether its why still holds. */
interface HashedSection extends GuideAskSection {
  paths: string[]
  patchHash: string
}

const guideStore = () => namedStore<StoredGuide>('pr-review-guides')

const guideKey = ({ repoRoot, prNumber }: GuideInput) => `${repoRoot}:::${prNumber}`

/** GitHub leaves out the patch of a large or binary file, so a section with one gets the head in
 *  its hash: its why is never reused for another head. */
function hashSection(
  paths: string[],
  at: { headSHA: string; patches: Map<string, string | undefined> }
): string {
  const files = [...paths].sort().map((path) => [path, at.patches.get(path) ?? null])
  const unseen = files.some(([, patch]) => patch === null) ? at.headSHA : null
  return createHash('sha256').update(JSON.stringify({ files, unseen })).digest('hex')
}

function hashed(input: GuideInput, patches: Map<string, string | undefined>): HashedSection[] {
  return input.sections.map(({ id, role, paths }) => ({
    id,
    role,
    paths,
    patchHash: hashSection(paths, { headSHA: input.headSHA, patches }),
    patches: paths.map((path) => ({ path, patch: patches.get(path) })),
  }))
}

/** The stored why of a section whose id and patches are unchanged, else undefined. */
function storedWhy(stored: StoredGuide | undefined, section: HashedSection): string | undefined {
  const same = stored?.sections.find(
    (s) => s.id === section.id && s.patchHash === section.patchHash
  )
  return same?.why ?? undefined
}

async function writeGuide(
  input: GuideInput,
  sections: HashedSection[],
  whys: Map<string, string | null>
) {
  const store = await guideStore()
  const entry: StoredGuide = {
    headSHA: input.headSHA,
    sections: sections.map(({ id, paths, patchHash }) => ({
      id,
      paths,
      patchHash,
      why: whys.get(id) ?? null,
    })),
  }
  store.set(guideKey(input), entry)
}

async function buildGuide(ctx: GuideContext, input: GuideInput): Promise<GuideResult> {
  const patches = ctx.patchesFor(input.repoRoot, input.prNumber, input.headSHA)
  if (!patches) return { error: 'NO_PATCHES' }
  const sections = hashed(input, patches)
  const stored = (await guideStore()).get(guideKey(input))
  const whys = new Map<string, string | null>()
  for (const section of sections) whys.set(section.id, storedWhy(stored, section) ?? null)
  const fresh = sections.filter((section) => whys.get(section.id) === null)
  if (fresh.length > 0) {
    const answer = await ctx.ask({ prNumber: input.prNumber, sections: fresh })
    if ('error' in answer) return answer
    for (const { id, why } of answer.sections) whys.set(id, why)
  }
  await writeGuide(input, sections, whys)
  const answered = sections.map(({ id }) => ({ id, why: whys.get(id) ?? null }))
  return { guide: { headSHA: input.headSHA, sections: answered } }
}

/** Answers the guide of the pull request head, sharing the run of a call already writing it. */
function guideOf(ctx: GuideContext, input: GuideInput): Promise<GuideResult> {
  if (!ctx.guideTextOn()) return Promise.resolve({ off: true })
  const key = `${input.repoRoot}:::${input.prNumber}:::${input.headSHA}`
  const running = ctx.inFlight.get(key)
  if (running) return running
  const written = buildGuide(ctx, input).finally(() => ctx.inFlight.delete(key))
  ctx.inFlight.set(key, written)
  return written
}

export function guideChannel(ctx: GuideContext): ChannelSpec {
  return defineChannel({
    channel: 'review-agent:guide',
    schema: GuidePayload,
    invalid: VALIDATION_ERROR,
    run: (input) => guideOf(ctx, input),
    onError: errorEnvelope,
  })
}
