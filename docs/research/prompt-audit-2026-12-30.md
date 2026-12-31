# Prompt audit: agent config and constitution (2026-12-30)

The maintainer approved every edit below on 2026-12-30, and the pull request that adds this file applies them. It also fixes the model prices and every flag except loading the constitution at the start.

## Summary

The tone of these files already suits current models. The trouble is old facts and gates. A model that follows rules closely acts on both.

- The constitution allows something the code removed. Principle II lets one extension call another, but SDK 6.0.0 took that away.
- A third of the constitution is old amendment notes. They describe rules that no longer hold, and an agent reads them before the first real rule.
- The constitution says no work starts without "a ratified specification". Spec Kit did that step, and it's gone. Read closely, the rule stops every feature.

Counts: 2 findings on dated prompt text (group 1), 12 on config files (group 2), none on tool descriptions (group 3), and 1 on request code (group 4). There are 5 flags.

This audit did not run your code or prompts, so it has not measured what any change does on your project. Test each change before you rely on it.

## Assumptions

- **Scope:** `.claude/`, every `CLAUDE.md`, the constitution, the PR template, `.foundry/rules/`, and the Foundry roles, rules, recipes and skill.
- **Target:** Claude Opus 5.6 for these files. Foundry's deep roles run `opus`, and its fast roles run `haiku`.
- **Left out:** your own `~/.claude` files, and the review prompts in `extensions/git-integration/src`.
- `.claude/settings.json` and `.claude/launch.json` were read because you named the folder. Neither one sets anything.
- .env files, credential files, private keys, and a coding agent's settings and MCP files are outside this audit, so a prompt or model ID kept in one may not have been checked.

## Findings

Line numbers are from commit `019488a4a`.

| #   | Location                                                                                  | Evidence                                                                                               | Pattern                           | Why it no longer fits                                                                                                                                                    | Confidence | Action                                                              |
| --- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- | ------------------------------------------------------------------- |
| 1   | `docs/CONSTITUTION.md:259`, `:294-296`, `:312-313`                                        | "An extension MAY offer an API to other extensions by returning it from `activate`"                    | 2: stale fact and conflict        | SDK 6.0.0 removed this (`packages/extension-sdk/CHANGELOG.md:61`, ADR 133). `scripts/CLAUDE.md:14` says extensions can't reach each other.                               | High       | rewrite                                                             |
| 2   | `docs/CONSTITUTION.md:272`, `extensions/CLAUDE.md:9`, `docs/EXTENSION-DEVELOPMENT.md:166` | "core source (`src/**`)"                                                                               | 2: stale path                     | The core moved to `packages/core-*/`. The root `src/` has no tracked files.                                                                                              | High       | rewrite                                                             |
| 3   | `extensions/foundry/CLAUDE.md:35`                                                         | "The core starts agents with `clientCapabilities: {}`, so `AskUserQuestion` is unavailable"            | 2: stale fact                     | `agent-service.ts:447` has sent form support since 2026-12-06 (`9235ee1fd`). See the first flag.                                                                         | High       | rewrite                                                             |
| 4   | `extensions/foundry/CLAUDE.md:153`                                                        | "See `specs/037-foundry-software-factory/contracts/extension-api-issues.md`"                           | 2: stale path                     | Line 5 of the same file says `specs/` is gone.                                                                                                                           | High       | remove                                                              |
| 5   | `extensions/foundry/CLAUDE.md:157`                                                        | "the dependencies of Foundry are `zod` … and `js-yaml`"                                                | 2: stale fact                     | `package.json` also has `@tanstack/react-query`, which line 64 tells the reader to use.                                                                                  | High       | rewrite                                                             |
| 6   | `extensions/foundry/CLAUDE.md:169`                                                        | "checks the core, both packages and every extension"                                                   | 2: stale fact                     | There are now seven folders in `packages/`.                                                                                                                              | High       | rewrite                                                             |
| 7   | `extensions/git-integration/CLAUDE.md:89`                                                 | "through `invokeBridge<T>` (`src/api/bridge.ts`)"                                                      | 2: stale symbol                   | No code has that name. `src/api/git.ts` uses `invoke<T>` from the SDK.                                                                                                   | High       | rewrite                                                             |
| 8   | `.github/PULL_REQUEST_TEMPLATE.md:19`                                                     | "passes (coverage ≥ 80%)"                                                                              | 2: conflict                       | Principle VI says Vitest has no limit. Codecov checks the changed lines.                                                                                                 | High       | rewrite                                                             |
| 9   | `.github/PULL_REQUEST_TEMPLATE.md:21`                                                     | "New IPC channels added to `extensions/foundry/IPC-CHANNELS.md` (Foundry) and … `manifest.ts`"         | 2: conflict                       | It can read as "add Foundry channels to both". `extensions/foundry/CLAUDE.md:144` forbids that.                                                                          | Medium     | rewrite                                                             |
| 10  | `docs/CONSTITUTION.md:1-237`                                                              | 13 "SYNC IMPACT REPORT" blocks                                                                         | 2: history narrative              | They take 10,593 of 29,820 bytes (`head -237 docs/CONSTITUTION.md \| wc -c`). They name dead rules, such as the Vitest coverage gate and `ci:local`.                     | Medium     | move to `docs/CONSTITUTION-HISTORY.md`                              |
| 11  | `docs/CONSTITUTION.md:534-535`                                                            | "No implementation begins without a ratified specification."                                           | 2: broad approval gate            | It dates from the first commit, and no reason or requester is on record. Nothing ratifies a spec now.                                                                    | Medium     | rewrite: start from an agreed request, ticket or spec               |
| 12  | `docs/CONSTITUTION.md:395-399`                                                            | "No PR is mergeable without updated documentation." and "until someone has reviewed the documentation" | 2: broad gate; 1c: over-specified | Read closely, a pure refactor needs a docs edit, and an agent must wait for an unnamed person.                                                                           | Medium     | rewrite: update docs the change makes wrong; the author checks them |
| 13  | `docs/CONSTITUTION.md:414`                                                                | "Every change must leave the codebase cleaner than it found it."                                       | 1c: over-specified                | It invites cleanup nobody asked for. Principle VII asks for no more than the spec needs.                                                                                 | Medium     | rewrite: a change removes the dead code it leaves behind            |
| 14  | six headings in `docs/CONSTITUTION.md`, four in the extension `CLAUDE.md` files           | "(NON-NEGOTIABLE)", "(MANDATORY)"                                                                      | 1a: pressure language             | The October audit kept these as Spec Kit markers, and Spec Kit is gone. They also hint that the other seven principles are optional, but root `CLAUDE.md` says none are. | Medium     | remove                                                              |

The patch raises the constitution to 12.0.0 and adds the amendment entry that Governance asks for.

## Beside the prompts: wrong prices for the newest models

`packages/core-shared/src/agents/model-prices.ts` matches a model by the start of its name. It has no rows for the newest models, so they get an older model's price. The app then shows the wrong cost.

| Model               | The app uses                     | [Published price](https://platform.claude.com/docs/en/about-claude/pricing) |
| ------------------- | -------------------------------- | --------------------------------------------------------------------------- |
| `claude-opus-5-6`   | $5 in, $25 out, $0.50 cache read | $4, $20, $0.20                                                              |
| `claude-fable-5-2`  | $10, $50, $1                     | $8, $40, $0.20                                                              |
| `claude-sonnet-5-6` | $2, $10, $0.20                   | $2, $10, $0.10                                                              |
| `claude-sonnet-5-5` | $2, $10, $0.20                   | $2, $10, $0.10                                                              |

`model-prices.spec.ts` also expects $0.20 for Sonnet 5.5, so that test must change too. Haiku 5.5 costs five times more on prompts over 100,000 tokens, and the table can't express that.

## Flags

- **A Foundry agent may wait on a question.** The core shows an agent's question in its tab and waits for an answer (`agent-service.ts:616`). It only declines for `unattended` sessions, and `api.agents.start` sessions aren't. Foundry's deny rules don't list `AskUserQuestion`. I read this in the code and didn't reproduce it.
- **The constitution isn't loaded at the start.** Root `CLAUDE.md` names the file, so an agent has to choose to open it. Writing `@docs/CONSTITUTION.md` would load it every time. That adds about 19 KB to each session after this patch.
- **A lint message is out of date.** `.oxlintrc.json` says six times that an extension "is reached through its activate() exports". Finding 1 covers why that's wrong.
- **A Vitest note may be out of date.** `extensions/task-vault/CLAUDE.md:40` cites Vitest 4.1.11, but 5.1.2 is installed. Check if its fake timers now control `Temporal.Now`.
- **Thread summaries may load your settings.** `branch-name.ts` sets `settingSources: []` to keep them out. `thread-summary.ts` doesn't.

## Kept on purpose

- `MUST` and `MUST NOT` in the constitution. They mark rules, and most carry a reason.
- The Red, Green, Refactor steps, because their order matters.
- All of Principle XIV. Its rules matched the CI file, the Vitest config and the branch protection where I checked them.
- Every Foundry role, rule, recipe and skill. Their effort levels, `medium` and `high`, suit Opus 5.6.
- The "never" lists in the extension files. They protect real boundaries.
- Repeated rules that agree with each other.
