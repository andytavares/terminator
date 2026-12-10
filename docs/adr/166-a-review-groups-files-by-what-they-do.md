# ADR 166: A review groups files by what they do, and the agent says why

**Status**: Accepted

**Date**: 2026-12-10

**Supersedes in part**: [ADR 072](072-a-review-reads-definitions-before-callers.md) (its chapter grouping by folder; the reading order stays)

## Context

Chapters grouped a pull request's files by folder. A test and a doc could land in one chapter called "Root". A chapter's only text was "Changes X, Y", and its line counts mixed tests with code. So a reviewer couldn't tell where the change starts or how much code there is to read.

## Decision

- Code gives each changed file one role: core, supporting, test, docs or generated. A lockfile, a snapshot or a file `.gitattributes` marks `linguist-generated` is generated. A test or doc path pattern, or `linguist-documentation`, decides the rest. A code file that uses no symbol from another changed code file is core. Any other code file is supporting.
- Chapters are the roles, in that order: Core change, Supporting, Tests, Docs, Generated. Files keep the reading order inside a chapter.
- The review agent writes why each core and supporting section exists. It runs read-only (ADR 073) on the patches already fetched. The text is stored per pull request and reused while a section's patches are unchanged.
- The setting `review.guideText` turns the agent text off. Roles and order never need the agent.

## Consequences

- A saved chapter id from a folder chapter no longer matches. The review opens on the first chapter, and a reorder saved for an old chapter is ignored.
- The agent runs once per head for a PR of 100 lines or more. A push asks again only for the sections whose patches changed.
- Roles are pattern rules. A test that lives outside a test folder and has no test suffix reads as code.
