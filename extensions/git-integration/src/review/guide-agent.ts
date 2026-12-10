import {
  GuideOutputSchema,
  type GuideSection,
  type GuideSectionWhy,
} from '../schemas/review-agent.schema.js'
import {
  READ_ONLY_RULE,
  UNTRUSTED_TEXT_RULE,
  TRUNCATED_NOTE,
  askAgent,
  cappedDiff,
  firstJsonObject,
  newRunControl,
  withJsonReplyRule,
  type AgentExit,
  type RunAgentReviewDeps,
} from './review-agent.js'

/** A section to explain, with the patch of each of its files (undefined for a file with no text diff). */
export interface GuideAskSection extends Pick<GuideSection, 'id' | 'role'> {
  patches: Array<{ path: string; patch: string | undefined }>
}

export interface RunGuideInput {
  prNumber: number
  sections: GuideAskSection[]
  /** Where the agent runs: a guide reads no checkout. */
  cwd: string
  model: string
  effort?: string
  timeoutMs: number
}

/** The agent's answer: a why for every section asked, or why there is none, in plain words. */
export type GuideAnswer = { sections: GuideSectionWhy[] } | { error: string }

export interface RunGuideResult {
  done: Promise<GuideAnswer>
  cancel: () => void
}

const GUIDE_ASK =
  'For each section of this large pull request, write why it is in the change: what the section ' +
  'does and why this pull request needs it. At most three short sentences, in plain words. ' +
  'A core section holds the main change; a supporting section holds what follows from it.'

const NO_GUIDE = 'The review agent answered without a usable guide.'

function sectionText({ id, role, patches }: GuideAskSection): string {
  const files = patches.map(({ path, patch }) =>
    patch ? `${path}\n${patch}` : `${path} (no text diff)`
  )
  return [`## ${id} (${role})`, ...files].join('\n')
}

function buildGuidePrompt({ prNumber, sections }: Pick<RunGuideInput, 'prNumber' | 'sections'>) {
  const { diffText, truncated } = cappedDiff(sections.map(sectionText).join('\n\n'))
  return [
    `${GUIDE_ASK} This is pull request #${prNumber}.`,
    '',
    READ_ONLY_RULE,
    UNTRUSTED_TEXT_RULE,
    ...(truncated ? ['', TRUNCATED_NOTE] : []),
    '',
    diffText,
  ].join('\n')
}

function guideJsonSchema(): Record<string, unknown> {
  const text = { type: 'string' }
  return {
    type: 'object',
    additionalProperties: false,
    required: ['sections'],
    properties: {
      sections: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'why'],
          properties: { id: text, why: text },
        },
      },
    },
  }
}

/** A why for each asked id, in the order asked: ids nobody asked for are dropped, a missing one gets null. */
function guideFromReply(text: string, asked: GuideAskSection[]): GuideAnswer {
  try {
    const parsed = GuideOutputSchema.safeParse(firstJsonObject(text))
    if (!parsed.success) return { error: NO_GUIDE }
    const whys = new Map(parsed.data.sections.map(({ id, why }) => [id, why]))
    return { sections: asked.map(({ id }) => ({ id, why: whys.get(id) ?? null })) }
  } catch {
    return { error: NO_GUIDE }
  }
}

function guideFromExit(exit: AgentExit, asked: GuideAskSection[]): GuideAnswer {
  if (exit.kind === 'cancelled') return { error: 'Guide cancelled.' }
  if (exit.kind === 'failed') return { error: exit.error }
  return guideFromReply(exit.text, asked)
}

/** Asks the review agent, read-only, why each section is in the pull request. */
export function runGuide(input: RunGuideInput, deps: RunAgentReviewDeps): RunGuideResult {
  const control = newRunControl(deps)
  const { cwd, model, effort, timeoutMs, sections } = input
  const prompt = withJsonReplyRule(buildGuidePrompt(input), guideJsonSchema())
  return {
    done: askAgent({ prompt, cwd, model, effort, timeoutMs }, deps.runOnce, control).then((exit) =>
      guideFromExit(exit, sections)
    ),
    cancel: control.cancel,
  }
}
