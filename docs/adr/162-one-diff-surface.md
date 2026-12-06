# ADR 162: One diff surface

**Status**: Accepted

**Date**: 2026-12-06

**Supersedes in part**: [ADR 141](141-one-diff-view-in-extension-ui.md), its line "The Reviews tab keeps `DiffLineRows`"

## Context

ADR 141 put the Git tab and the agent tab on `DiffView`, but left the Reviews tab on `DiffLineRows` and `diff-pane/rows.tsx`, because those have comment buttons, insight chips, word marks, moved rows, folds and gap expanders. The conflict solver draws a third table in `ConflictPanel.tsx`. So we have three diff renderers, and they already disagree: the review rows mark changed words and DiffView doesn't, and both share the `diff-line` class names, so a rule in one stylesheet reaches the other.

The unified review design gives every diff the same rows: a 4px edge whose colour says who wrote the line, old and new numbers, a `+`/`-` sign, the code, and notes drawn under the line they belong to.

## Decision

`DiffSurface` in `packages/extension-ui` draws every line diff. It takes data only, as ADR 141 asked:

- `hunks`: each a `header` and `lines`. A line has `type` (`add`, `remove` or `context`), `content`, `oldLineNumber`, `newLineNumber`, and optional `words` (changed-word spans the surface marks on top of the code).
- `toHtml`: the caller's highlighter. Absent, the surface escapes the text. Only `toHtml` output or escaped text reaches `dangerouslySetInnerHTML`, the rule in `extensions/git-integration/CLAUDE.md` "Rendering untrusted text".
- `layout` (`unified` or `split`), `density` (`comfortable` 20px rows or `compact` 18px rows), and `sideLabels` for the split column headers.

Behaviour that belongs to one screen comes in through optional slots, each a function of the line:

| Slot                      | Draws                                                       | Reviews tab uses it for                                               |
| ------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------- |
| `notesFor(line)`          | a full-width row under the line                             | `LaneNote` threads, agent findings, the draft composer, hotspot notes |
| `rowBefore(line)`         | a full-width row above the line                             | the moved-block marker                                                |
| `gutterAction(line)`      | a control in the line's number cell, shown on hover         | the add-comment button                                                |
| `edgeFor(line)`           | the 4px edge colour: `you`, `agent`, `people` or `blocking` | who wrote the note on the line                                        |
| `hunkHeader(hunk, index)` | the hunk's header row in place of its text                  | the gap expander, the symbol header, a fold                           |

A screen that passes no slot gets a plain, read-only diff, which is what the Git tab and agent tab need.

Folds, moved blocks and gap expanders stay with the caller, because each needs state and actions only the review pane has (`toggleFold`, `toggleMoved`, `goToPath`). The surface gives them a place to draw: a fold is a hunk with no lines and a `hunkHeader`, a revealed gap line is a context line, and a moved block is a `rowBefore` row. A hunk with an empty `header` draws no header row, and the columns have fixed widths, so a virtual list can draw one surface per item and the columns still line up.

`LaneNote` is the box a note sits in: a 3px left edge in its lane colour, a header slot, a body, and an actions slot. An agent's note is dashed with the `--tm-lane-agent-bg` fill, because it stays private until you post it.

The styles use new `tmui-diff` and `tmui-lane-note` class names and `--tm-*` tokens only. Diff washes use `--tm-diff-added-bg`, `--tm-diff-removed-bg` and their `-word-bg` tokens; edges use `--tm-lane-*` and `--tm-state-blocking`.

## Consequences

- A change to how a diff looks is made once, and shows in the Reviews tab, the Git tab, the agent tab and the conflict solver.
- Every caller now draws with `DiffSurface`, so `DiffView` and `DiffLineRows` are gone. `DiffSurface` keeps its own `escapeHtml` and word-mark function, because a shared package can't import from an extension. `diff-pane/word-diff.ts` stays in git-integration, because the review pane and the conflict solver build their word spans with it.
- The new class names don't collide with `diff-table` and `diff-line`, so moving a caller can't restyle one that hasn't moved.
- Highlight caching is the caller's job, inside `toHtml`. The Reviews tab keeps its module cache.
