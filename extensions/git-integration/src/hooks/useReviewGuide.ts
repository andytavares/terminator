import { useEffect, useState } from 'react'
import { reviewAgentAPI } from '../api/review-agent'
import { reviewBand } from '../review/review-layout'
import type { GuideSection } from '../schemas/review-agent.schema'
import type { Chapter, PrReviewDetail } from '../schemas/pr-review.schema'

/** `small`: the pull request fits one page, so there is no guide. `off`: the setting is false. */
type GuideState = 'off' | 'small' | 'loading' | 'ready' | 'error'

/** The guide's state, and the why of each section by chapter id; null when the agent gave none. */
export interface ReviewGuide {
  state: GuideState
  whys: Record<string, string | null>
}

type Outcome = ReviewGuide & { state: 'off' | 'ready' | 'error' }

const OFF: Outcome = { state: 'off', whys: {} }
const FAILED: Outcome = { state: 'error', whys: {} }
const SMALL: ReviewGuide = { state: 'small', whys: {} }
const LOADING: ReviewGuide = { state: 'loading', whys: {} }

/** One request per repository, pull request and head, shared by every caller; a failure is dropped
 *  so the next caller asks again. */
const requests = new Map<string, Promise<Outcome>>()

/** Only core and supporting sections get a why. */
function guideSections(chapters: Chapter[]): GuideSection[] {
  return chapters.flatMap((chapter) =>
    chapter.role === 'core' || chapter.role === 'supporting'
      ? [{ id: chapter.id, role: chapter.role, paths: chapter.files.map((f) => f.path) }]
      : []
  )
}

async function askForGuide(repoRoot: string, pr: PrReviewDetail): Promise<Outcome> {
  const settings = await reviewAgentAPI.settings()
  if (!settings.guideText) return OFF
  const result = await reviewAgentAPI.guide({
    repoRoot,
    prNumber: pr.number,
    headSHA: pr.headSHA,
    sections: guideSections(pr.chapters),
  })
  if ('off' in result) return OFF
  if ('error' in result) return FAILED
  const whys = Object.fromEntries(result.guide.sections.map((s) => [s.id, s.why]))
  return { state: 'ready', whys }
}

function requestGuide(key: string, repoRoot: string, pr: PrReviewDetail): Promise<Outcome> {
  const known = requests.get(key)
  if (known) return known
  const request = askForGuide(repoRoot, pr)
    .catch(() => FAILED)
    .then((outcome) => {
      if (outcome.state === 'error') requests.delete(key)
      return outcome
    })
  requests.set(key, request)
  return request
}

/** The review guide of a pull request: why each core and supporting section exists, written by the
 *  review agent. Asked only when the pull request is over the page band and the setting is on. */
export function useReviewGuide(repoRoot: string, pr: PrReviewDetail): ReviewGuide {
  const isSmall = reviewBand(pr.chapters.flatMap((chapter) => chapter.files)) === 'page'
  const key = `${repoRoot}#${pr.number}#${pr.headSHA}`
  const [settled, setSettled] = useState<{ key: string; outcome: Outcome } | null>(null)
  useEffect(() => {
    if (isSmall) return
    let cancelled = false
    void requestGuide(key, repoRoot, pr).then((outcome) => {
      if (!cancelled) setSettled({ key, outcome })
    })
    return () => {
      cancelled = true
    }
  }, [key, isSmall, repoRoot, pr])
  if (isSmall) return SMALL
  return settled?.key === key ? settled.outcome : LOADING
}
