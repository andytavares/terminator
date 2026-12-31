## What

<!-- One paragraph: what changed and why. Describe the decision, not the diff. -->

## Release notes

<!-- Bullets for people who use the app, in plain words. The release uses this section as its notes. Write "Internal changes only." when users see nothing new. -->

## How to test

<!-- Steps a reviewer follows to verify the behavior. Name what to look for. -->

1.
2.

## Checklist

- [ ] `npm run lint` passes
- [ ] `npm run test` passes (Codecov checks that 80% of the changed lines are covered)
- [ ] `npm run build:extensions` succeeds
- [ ] New core IPC channels added to `packages/core-shared/src/electron-api/manifest.ts`; new Foundry channels added to `extensions/foundry/IPC-CHANNELS.md` only
- [ ] README / docs updated if user-facing behavior changed
- [ ] No `console.log` left in production paths

## Notes for reviewer

<!-- Tricky parts, deliberate trade-offs, and context the diff does not show. Delete this section if you have nothing to add. -->
