#!/usr/bin/env node
// node scripts/rerun-unstarted.mjs: reruns a failed CI run on main when its only unfinished jobs
// never got a runner, as Package and macOS Start did when GitHub had no macOS capacity (ADR 171).
// A job that never started has no verdict, so this repeats no check. Any real failure stands.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/** The run's first attempt plus five reruns, so a GitHub outage still ends red. */
export const MAX_ATTEMPTS = 6
const NOT_ACQUIRED = /was not acquired by Runner/

const unfinished = (job) => job.conclusion !== 'success' && job.conclusion !== 'skipped'
const neverStarted = (job) =>
  job.conclusion === 'cancelled' && job.annotations.some((message) => NOT_ACQUIRED.test(message))

/** True when every unfinished job of the attempt never got a runner and attempts are left. */
export function shouldRerun(jobs, attempt) {
  const open = jobs.filter(unfinished)
  return attempt < MAX_ATTEMPTS && open.length > 0 && open.every(neverStarted)
}

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' })

const annotationsOf = (repo, job) =>
  gh('api', `repos/${repo}/check-runs/${job.id}/annotations`, '--jq', '.[].message').split('\n')

/** The attempt's jobs, with GitHub's annotations on each one that didn't pass or skip. */
function jobsOf(repo, runId, attempt) {
  const lines = gh(
    'api',
    '--paginate',
    `repos/${repo}/actions/runs/${runId}/attempts/${attempt}/jobs`,
    '--jq',
    '.jobs[]|{id,name,conclusion}'
  )
  return lines
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .map((job) => ({ ...job, annotations: unfinished(job) ? annotationsOf(repo, job) : [] }))
}

function main() {
  const { REPO: repo, RUN_ID: runId, RUN_ATTEMPT } = process.env
  const attempt = Number(RUN_ATTEMPT)
  const jobs = jobsOf(repo, runId, attempt)
  for (const job of jobs.filter(unfinished)) console.log(`${job.name}: ${job.conclusion}`)
  if (!shouldRerun(jobs, attempt)) {
    console.log(`Run ${runId} attempt ${attempt} keeps its result.`)
    return
  }
  console.log(`::notice::Rerunning the jobs of run ${runId} that never got a runner.`)
  gh('run', 'rerun', runId, '--failed', '--repo', repo)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
