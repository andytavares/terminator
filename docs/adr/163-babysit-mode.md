# ADR 163: Babysit mode

**Status**: Accepted

**Date**: 2026-12-06

**Extends**: [ADR 142](142-a-pr-event-can-resume-an-agent.md)

## Context

ADR 142 wakes an agent once per event: a check turns failed, someone comments, or the branch starts to conflict. It doesn't follow the pull request to the end. The operator still checks whether every check passed, every thread got an answer and the branch can merge.

The agent tab now has a **Babysit PR** toggle. SDK 6.4.0 adds three calls for it. `agents.onBabysit` says when the toggle changes. `agents.onIdle` says when a turn ends on its own with nothing queued. `agents.setBabysitStatus` shows one line under the toggle. The operator's rule: while babysit is on, the agent answers every comment. It keeps working until the pull request is green and ready to merge, and it never merges.

## Decision

The git-integration extension judges the pull request of a babysat session at these times:

- The toggle turns on.
- The session goes idle while the toggle is on.
- The poll comes due while checks run.
- The ADR 142 watch sees an event on that pull request, or sees it leave my list.

The pull request is the newest one whose head is the branch checked out in the session's folder. One GraphQL query reads its state, draft flag, merge state, review decision, latest checks, review threads, comments and reviews (`src/ipc/github/babysit-reads.ts`).

`babysitVerdict` in `src/home/babysit.ts` is pure and gives one of these:

| Verdict   | When                               | Status line                         | Sends     |
| --------- | ---------------------------------- | ----------------------------------- | --------- |
| `no-pr`   | the branch has no pull request     | No pull request for this branch     | nothing   |
| `ended`   | the pull request merged or closed  | cleared                             | nothing   |
| `act`     | at least one item below            | Working on N items                  | one round |
| `stopped` | an item is left after 30 rounds    | Stopped after 30 rounds — needs you | nothing   |
| `waiting` | no item, and some checks still run | Waiting on N checks                 | nothing   |
| `ready`   | no item and no running check       | Ready to merge                      | nothing   |

These are the items:

- a failed check, with the end of its job log
- an unresolved review thread, with its path, line, author and body
- a comment or review body from someone else, made after babysit turned on, with no later comment of mine
- changes requested
- a merge conflict
- the branch behind its base (`mergeStateStatus` `BEHIND`, which GitHub's GraphQL schema describes as "The head ref is out of date")
- a draft

A skipped or neutral check counts as passed. An item outranks running checks, so babysit sends a failed check at once, even while others run.

A round is one prompt. It starts "Sent by Terminator · pull request #N · babysit round k" and lists every item. It ends with the babysit rule: fix the cause, push, and reply to or resolve each thread. Keep going until green. Never merge, and never rerun a check to hide a flaky failure.

`waiting` reads again after 60 seconds. `ready`, `no-pr`, `stopped` and `ended` don't poll. The next idle or watch event judges again.

The `pr-watch` store keeps each pull request's state under `babysit:` plus the watch's key: when babysit turned on, and the rounds sent. Turning babysit on starts it again at round 0, because the toggle is the operator's own go-ahead. `ended` deletes it.

Turning babysit off stops the poll, drops the idle listener and clears the status line. A session that ends does the same.

When an ADR 142 event lands on a babysat pull request, the watch hands it to babysit and sends no wake. Babysit judges and sends at most one round. So the session never gets two prompts for one event. The watch still prompts sessions that don't babysit.

## Consequences

- Babysit never merges and never asks GitHub to merge. The operator merges.
- 30 rounds cap a loop where the agent can't fix an item, like a thread it replied to but can't resolve. The cap is per pull request, apart from the ADR 142 wake limit of 10.
- An unresolved thread stays an item until someone resolves it, even after the agent replied.
- A comment counts as answered once I comment after it. The agent posts as the gh user, so its replies count.
- The core doesn't save the toggle, and it starts off. After a restart, babysit stays off until the operator turns it on again.
- The poll is 60 seconds, faster than the two-minute dashboard refresh. A waiting session has nothing else to do until checks finish.
