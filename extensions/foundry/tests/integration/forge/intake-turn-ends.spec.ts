/**
 * The ways an intake turn can end other than with a proposal or a review on
 * time, through `activate`: a session that never started, a turn that ends
 * before its file is written, a session that ends with nothing, and a red team
 * round that could not start, wrote what it may not, or had no role to run.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'

import {
  clickToast,
  expectOrderOpened,
  fakeHost,
  seededRepository,
  temporaryDirectory,
  untilToastShown,
} from '../../helpers/foundry-host.js'
import { activateFoundry, deactivate, settleFoundryWork } from '../../helpers/foundry-activation.js'
import type { FoundryHost } from '../../helpers/foundry-host.js'
import { createOrderStore } from '../../../src/order/store.js'
import { orderDir } from '../../../src/data-root.js'
import { rungOutputPath } from '../../../src/line/rung-output.js'
import { convergeOrder, readyDraft } from '../../helpers/forge-turns.js'
import { ledgerActions, orderLedger, untilLedgerHas } from '../../helpers/order-ledger.js'
import { lastIntake } from '../../../src/forge/intake-outcome.js'
import { theRunner } from '../../helpers/supervision-mocks.js'
import { writeFileWithDirs } from '../../helpers/files.js'

vi.mock(
  '../../../src/runtime/supervised-runner.js',
  () => import('../../helpers/supervision-mocks.js')
)

let dataDir = ''
let repo = ''
let host: FoundryHost

beforeAll(async () => {
  const parent = temporaryDirectory('fdry-intake-ends')
  vi.stubEnv('HOME', path.join(parent, 'home'))
  host = fakeHost(() => dataDir)
  await activateFoundry(host)
})

// Each test's proofs and runs end before the next test, or the spec's folder, goes.
afterEach(settleFoundryWork)

afterAll(async () => {
  await deactivate()
  vi.unstubAllEnvs()
})

beforeEach(async () => {
  const parent = temporaryDirectory('fdry-intake-ends-order')
  dataDir = path.join(parent, 'records')
  repo = await seededRepository(parent)
  host.showToast.mockClear()
  theRunner.start.mockReset()
})

interface TurnInput {
  phase: 'architect' | 'red-team' | 'scout'
  onRegistered: (run: { sessionId: string; transcriptFrom: number }) => void
  onTurnEnd?: () => void
  onStructuredOutput?: (answer: unknown) => void
  onEnd: (exitCode: number | null) => void
  onAutoDenied: (tool: string, reason: string) => void
  /** Runs `end` once Foundry took in the session `start` answered (`helpers/supervision-mocks.ts`). */
  whenStarted: (end: () => void) => void
}

/** What a turn hands back once it is running. */
const startedTurn = (sessionId: string) => ({
  sessionId,
  transcriptFrom: 0,
  terminalSessionId: 't',
  transcriptPath: '/none',
})

const reviewPath = (round: number): string =>
  rungOutputPath(orderDir(dataDir, 'WO-1'), `review-${round}`)

const REFUSED = "Make it red: the architect's plan was refused and nothing changed."

/** Until the loop has given up on the architect and told the operator. */
async function untilRefusalIsSaid(): Promise<void> {
  await untilToastShown(host, REFUSED)
}

const DONT_ASK = 'Mode dontAsk is not available in this session'

/** A runner whose agent refuses to start, as the core reports it: the reason, then null. */
const refusesToStart = (reason?: string) =>
  (async (input: { onStartFailed?: (reason: string) => void }) => {
    if (reason !== undefined) input.onStartFailed?.(reason)
    return null
  }) as never

describe('an architect whose session never started', () => {
  it('writes one not-started line with the agent’s reason, and never retries', async () => {
    theRunner.start.mockImplementation(refusesToStart(DONT_ASK))
    expect((await convergeOrder(host, dataDir, readyDraft(repo))).error).toBe(DONT_ASK)
    await untilLedgerHas(dataDir, 'agent.not-started', DONT_ASK)
    await untilToastShown(host, `Make it red: Claude could not start the architect: ${DONT_ASK}`)
    await settleFoundryWork()
    clickToast(host, 'could not start the architect')
    expectOrderOpened(host, 'WO-1')
    const entries = await orderLedger(dataDir)
    expect(entries.filter((entry) => entry.action === 'agent.not-started')).toHaveLength(1)
    expect(entries.map((entry) => entry.action)).not.toContain('converge.refused')
    expect(theRunner.start).toHaveBeenCalledTimes(1)
    expect(lastIntake(entries)).toMatchObject({
      kind: 'not-started',
      actor: 'architect',
      reason: DONT_ASK,
    })
  })

  it('says Claude gave no reason, when the runner hands back no session and no reason', async () => {
    theRunner.start.mockImplementation(refusesToStart())
    expect((await convergeOrder(host, dataDir, readyDraft(repo))).error).toBe(
      'Claude did not say why.'
    )
    await untilLedgerHas(dataDir, 'agent.not-started', 'Claude did not say why.')
  })
})

describe('an architect whose start threw', () => {
  it('says it could not be started, when the runner fails with something not an error', async () => {
    theRunner.start.mockRejectedValue('no pty')
    expect((await convergeOrder(host, dataDir, readyDraft(repo))).error).toBe(
      'The architect could not be started.'
    )
  })
})

describe('an architect that answers in structured output', () => {
  it('applies the answer when it arrives, with no file and no turn end', async () => {
    const seen: { turn?: TurnInput } = {}
    theRunner.start.mockImplementation((async (input: TurnInput) => {
      seen.turn = input
      input.onRegistered({ sessionId: 'architect-1', transcriptFrom: 0 })
      return startedTurn('architect-1')
    }) as never)
    expect((await convergeOrder(host, dataDir, readyDraft(repo))).converging).toBe('architect-1')
    expect(seen.turn, 'the architect never started').toBeDefined()
    expect(await ledgerActions(dataDir)).not.toContain('order.redrafted')
    seen.turn?.onStructuredOutput?.({ note: 'thought about it' })
    expect((await untilLedgerHas(dataDir, 'order.redrafted')).reason).toBe('thought about it')
    expect(fs.existsSync(path.join(orderDir(dataDir, 'WO-1'), 'proposal.json'))).toBe(false)
  })

  it('asks Claude for the proposal schema', async () => {
    theRunner.start.mockImplementation(architectEndsWith(0))
    await convergeOrder(host, dataDir, readyDraft(repo))
    expect(theRunner.start.mock.calls[0][0]).toMatchObject({
      outputSchema: { type: 'object', additionalProperties: false },
    })
    await untilLedgerHas(dataDir, 'converge.refused')
    await untilRefusalIsSaid()
  })
})

/** An architect that registers, and whose session then ends with `exitCode`, having answered `proposal` if given. */
function architectEndsWith(exitCode: number | null, proposal?: unknown) {
  return (async (input: TurnInput) => {
    input.onRegistered({ sessionId: 'architect-1', transcriptFrom: 0 })
    if (proposal !== undefined) input.onStructuredOutput?.(proposal)
    input.whenStarted(() => input.onEnd(exitCode))
    return startedTurn('architect-1')
  }) as never
}

describe('an architect session that ends having written nothing', () => {
  it('is refused for writing no proposal when it exited', async () => {
    theRunner.start.mockImplementation(architectEndsWith(0))
    await convergeOrder(host, dataDir, readyDraft(repo))
    expect((await untilLedgerHas(dataDir, 'converge.refused')).reason).toBe(
      'the architect wrote no proposal'
    )
    await untilRefusalIsSaid()
  })

  it('is refused as never started when it has no exit code', async () => {
    theRunner.start.mockImplementation(architectEndsWith(null))
    await convergeOrder(host, dataDir, readyDraft(repo))
    expect((await untilLedgerHas(dataDir, 'converge.refused')).reason).toBe(
      'The architect could not be started.'
    )
    await untilRefusalIsSaid()
  })
})

describe('an architect session that exits with a failure code', () => {
  it('is refused with the exit code when it wrote no proposal', async () => {
    theRunner.start.mockImplementation(architectEndsWith(127))
    await convergeOrder(host, dataDir, readyDraft(repo))
    expect((await untilLedgerHas(dataDir, 'converge.refused')).reason).toBe(
      "The architect's terminal exited with code 127 before it wrote a plan. Its tab is still open."
    )
    await untilRefusalIsSaid()
  })

  it('has the proposal it answered with applied all the same', async () => {
    theRunner.start.mockImplementation(architectEndsWith(127, { note: 'wrote it, then died' }))
    await convergeOrder(host, dataDir, readyDraft(repo))
    expect((await untilLedgerHas(dataDir, 'order.redrafted')).reason).toBe('wrote it, then died')
  })
})

type Turn = (input: TurnInput) => Promise<unknown>

/** An architect that writes a proposal and ends its turn; the red team as `redTeam` has it. */
function turns(redTeam: Turn) {
  return (async (input: TurnInput) => {
    if (input.phase === 'red-team') return redTeam(input)
    input.onRegistered({ sessionId: 'architect-1', transcriptFrom: 0 })
    input.whenStarted(() => input.onStructuredOutput?.({ note: 'tightened' }))
    return startedTurn('architect-1')
  }) as never
}

/** A red team that registers, and writes `output` to its round's file before its turn ends. */
function redTeamWriting(output: unknown, before?: (input: TurnInput) => void): Turn {
  return async (input) => {
    before?.(input)
    writeFileWithDirs(reviewPath(1), output)
    input.onRegistered({ sessionId: 'red-team-1', transcriptFrom: 0 })
    input.whenStarted(() => input.onTurnEnd?.())
    return startedTurn('red-team-1')
  }
}

describe('a scout that never started', () => {
  it('is not-started with the agent’s reason, not "wrote nothing"', async () => {
    theRunner.start.mockImplementation((async (
      input: TurnInput & { onStartFailed: (r: string) => void }
    ) => {
      // Neither starts: an architect left running would end at teardown and be retried into the next test.
      input.onStartFailed(input.phase === 'scout' ? DONT_ASK : 'the architect is not under test')
      return null
    }) as never)
    const noEntryPoints = readyDraft(repo)
    await convergeOrder(host, dataDir, {
      ...noEntryPoints,
      context: { ...noEntryPoints.context, entryPoints: [] },
    })
    const line = await untilLedgerHas(dataDir, 'agent.not-started', DONT_ASK)
    expect(line.actor).toBe('role:scout')
    expect(await ledgerActions(dataDir)).not.toContain('scout.refused')
  })
})

describe('a red team round that never started', () => {
  it('is not-started with the agent’s reason, when the runner hands back no session', async () => {
    theRunner.start.mockImplementation(
      turns(async (input) => {
        ;(input as unknown as { onStartFailed: (reason: string) => void }).onStartFailed(DONT_ASK)
        return null
      })
    )
    await convergeOrder(host, dataDir, readyDraft(repo))
    const line = await untilLedgerHas(dataDir, 'agent.not-started', DONT_ASK)
    expect(line.actor).toBe('role:red-team')
    expect(await ledgerActions(dataDir)).not.toContain('red-team.refused')
  })

  it('is refused with the runner’s own reason, when the runner fails', async () => {
    theRunner.start.mockImplementation(
      turns(async () => {
        throw new Error('no terminal could be opened')
      })
    )
    await convergeOrder(host, dataDir, readyDraft(repo))
    expect((await untilLedgerHas(dataDir, 'red-team.refused')).reason).toBe(
      'no terminal could be opened'
    )
  })
})

describe('a red team round that writes what it may not', () => {
  it('is refused with what was wrong with it, and nothing it wrote is kept', async () => {
    theRunner.start.mockImplementation(turns(redTeamWriting({ redTeam: 'not a list' })))
    await convergeOrder(host, dataDir, readyDraft(repo))
    expect((await untilLedgerHas(dataDir, 'red-team.refused')).reason).not.toBe(
      'the red-team wrote nothing'
    )
    expect((await createOrderStore(dataDir).load('WO-1'))?.redTeam).toEqual([])
  })

  it('has a tool it was refused said on the feed', async () => {
    const refuseEdit = (input: TurnInput) =>
      input.onAutoDenied('Edit', 'the red team reads; it does not edit')
    theRunner.start.mockImplementation(turns(redTeamWriting({ redTeam: [] }, refuseEdit)))
    await convergeOrder(host, dataDir, readyDraft(repo))
    await untilLedgerHas(dataDir, 'review.round')
    const feed = (await host.call('foundry:feed-list')) as { entries: Array<{ summary: string }> }
    expect(feed.entries.map((entry) => entry.summary)).toContain(
      'refused Edit: the red team reads; it does not edit'
    )
  })
})

describe('a red team with no role to run', () => {
  it('is refused with why its role could not be read', async () => {
    fs.mkdirSync(path.join(dataDir, 'roles'), { recursive: true })
    fs.writeFileSync(path.join(dataDir, 'roles', 'red-team.yaml'), 'schemaVersion: [\n')
    theRunner.start.mockImplementation(turns(redTeamWriting({ redTeam: [] })))
    await convergeOrder(host, dataDir, readyDraft(repo))
    expect((await untilLedgerHas(dataDir, 'red-team.refused')).reason).toMatch(/red-team/)
    expect(theRunner.start.mock.calls.map((call) => (call[0] as TurnInput).phase)).toEqual([
      'architect',
    ])
  })
})
