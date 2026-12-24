<!--
This repository is public. Do not put the flaw, the fix, the winning move or proof, the flag
or the report text anywhere in this PR: not in the code, comments, description, commit
messages or screenshots. They go to the maintainers privately (CONTRIBUTING section 8).
-->

## Summary

<!-- Imperative title above, e.g. "Add Level 5: Night Shift". One sentence on what this PR does. -->

## The level

<!-- What the system in the level is for, as a player sees it before solving. Difficulty: 1 to 4. -->

## Private material

<!-- Tick what you have ready. Do not paste any of it. A maintainer will arrange a private channel. -->

- [ ] I have the solution tests, the answers entry and the level notes, and have sent them to the maintainers privately or am holding them until a maintainer arranges a channel
- [ ] The solution tests pass: the exploit wins and every control does not
- [ ] The exploit works against a real ledger
- [ ] With the fix applied locally, the exploit fails

## Checklist

- [ ] One level per PR; no unrelated changes
- [ ] `./damlw build` passes and the rebuilt `damlnaut-<version>.dar` is committed under `packages/`
- [ ] No solution, winning proof, flag, report text or note on the flaw in the code, comments, commits, description or screenshots
- [ ] `npm run typecheck` and `npm run build` pass
- [ ] Every wallet command uses a unique command id (`nonce()`)
- [ ] Consuming choices handled in the UI; bootstrap endpoints idempotent
- [ ] `CHANGELOG.md` updated
- [ ] No secrets, `.env`, `dist/` or scratch files committed
- [ ] Nothing shown before the solve gives the answer away (CONTRIBUTING section 4)

## Screenshots

<!-- The level in the UI, before it is solved. No winning move, Logs entry or report. Include dark mode if you changed styles. -->
