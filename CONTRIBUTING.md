# Contributing a level to Damlnaut

Thanks for wanting to add a level. This guide is the style guide for pull requests
that add or change a **game level**. It is based on how Levels 0 and 1 are built, so
follow those two as the reference implementations.

A level is **one deliberately flawed Daml contract plus a verifier**. The player
finds the flaw, exploits it through a Canton wallet, and the verifier hands out a flag.

> **Status of this project.** Five levels are live (00 The bare proof, 01 Settlement
> Day, 02 Order Book, 03 Prize Vault, 04 The Relayer). Level 05 is next. Everything else
> is a proposal. Open an issue before you build, so we do not both build the same level.

> **Solutions stay private.** This repository is public and does not contain the answers.
> Your pull request carries the level; the solution goes to the maintainers privately.
> Section 8 says what goes where.

---

## 1. Before you write code: propose the level

Open an issue titled `Level proposal: <name>` with the difficulty (a number from 1 to 4,
see section 3) and one sentence on what the system in the level is for. The issue is
public, so do not describe the bug in it. Say that you have the details below ready, and
a maintainer will arrange a private channel for them:

| Field | What to write |
|---|---|
| **Bug class** | One sentence, for example "propose/accept replay via a `nonconsuming` choice" |
| **Source** | Where the pattern comes from (audit, CVE, curriculum section, your own find) |
| **Win condition** | The observable state the verifier checks, in one sentence |
| **Control case** | What a *wrong* attempt does (a plausible attempt that must **not** win) |
| **Fix** | The change that closes the bug |

The name in the title must already follow the no-spoilers rules in section 4.

If the level comes from someone else's material, name it in the private details, not in the
issue, the PR or the game, and keep their license notice
(for example the MIT-licensed
[Canton/Daml auditor bootcamp](https://github.com/gdroz3r/Canton-daml-auditor-bootcamp)).

---

## 2. What makes a good level

1. **One flaw per level.** If you find a second bug while building, fix it or make it a
   separate level. An *unintended* second bug makes the level unfair.
2. **Mechanical win condition.** The contract itself creates a `FlagProof` whose `proof`
   string records what happened, such as `shipped@12.0`. The verifier compares that
   string with the one it expects. No human judgement. The string states a fact and never
   says whether the player won (see section 4).
   **The proof must come from a contract the curator signed.** `FlagProof` has the curator
   as a signatory, so only a choice on a curator-signed contract can create one. Never add
   a template that the player signs alone and whose choice creates a proof: the player
   could then create that template with any fields they like and win without the exploit.
   Add a `submitMustFail` case to your solution tests showing the player cannot create your templates directly.
3. **A control that fails.** There must be an obvious wrong attempt that produces a
   non-winning proof. This teaches the player that the check really is the bug.
4. **Realistic.** The flaw should look like something an auditor would see in a real
   Daml application. Avoid puzzles that only exist in the game.
5. **Teaches one thing.** State in the level notes what a player learns. If you cannot say it in a
   sentence, split the level.
6. **Self-contained.** No external services, no secrets, no network calls beyond the
   Canton ledger the game already uses.
7. **Fix is known.** Write the fix down, and check that applying it makes the exploit fail.

**The flag is not the challenge.** Flag values and winning proofs are kept out of this
repository, but anyone who solves a level knows them. The `Flag` contract on the ledger
proves completion; the challenge is the exploit. Do not build a level whose difficulty
relies on hiding the flag or the proof text.

**Privacy levels need extra care.** Each guest has their own ledger user and can read
only as their own party, but all players share one participant, and the curator sees
every fixture. A level where "who can see what" is the exploit must say how it will
work, and must be tested. Open an issue first.

---

## 3. Difficulty

`difficulty` in `src/cases.ts` is a number from 1 to 4. The game shows it as a thunderbolt
that fills up.

| Number | Label | Meaning |
|---|---|---|
| 1 | warm-up | Follow the on-screen steps |
| 2 | easy | One idea, reachable in a move or two once the player has read the code |
| 3 | medium | Needs an input or a sequence of moves that is not obvious |
| 4 | hard | Needs reasoning across several templates, parties or steps |

Difficulty changes how hard the bug is to find, not how much the text gives away. No
level describes the mechanism, whatever its number.

---

## 4. No spoilers

Players are meant to find the bug by reading and trying. Nothing they can see before
they solve a level may name the bug, the fix, the missing check or the winning move.

This applies to:

- the level source, `daml/Damlnaut/LevelN.daml`: comments, names and error messages
- the case `title`, `slug`, `tagline`, `brief`, `goal` and `hints` in `src/cases.ts`
- labels, notes and log lines in the attack panel, `src/ui/Moves.tsx`
- fixture labels the curator seeds, such as order or market names
- proof strings, which show up in Logs
- `README.md`, `CHANGELOG.md` and `docs/`
- code comments anywhere, commit messages, issues, and the PR's text and screenshots

How to write them:

- **Goal:** the end state, not the way there. Good: "Buy the 250.0 prize." Bad: anything
  that says what to pass or which choice to misuse.
- **Hints:** one or two short sentences each, because each is on screen for 10 seconds.
  They say where to look or what to ask. The last one still leaves the final step to the
  player.
- **Labels:** do not mark one option as odd, unsafe or out of date. Show the plain value.
- **Proof strings:** record a neutral fact, such as `shipped@12.0`. The verifier decides
  whether it wins.
- **Source:** do not say in the game or the PR what a level is based on. Credit goes in the
  level notes (section 10).

The explanation may live only in the private solutions repository, which maintainers
check out at `private/`:

- the level's entry in `private/answers.json`: `expectedProof`, `flagValue`, and the
  `rootCause`, `fix` and `lesson` of the `report`, which the backend sends after the solve
- `private/daml/daml/SolutionLevelN.daml`
- `private/scripts/demo-solve.mts`
- `private/level-notes.md`

Before you open the PR, give the level's text to someone who has not seen the code. If
they can name the bug or the winning move from the words alone, rewrite it.

---

## 5. The files a level touches

Use Level 1 as the template. A complete level changes these places in this repository:

| Area | File | What to add |
|---|---|---|
| Daml | `daml/Damlnaut/LevelN.daml` | Module `Damlnaut.LevelN`, imports `Damlnaut.FlagIssuer`, creates a `FlagProof` with `level = "level-N"` |
| Shared config | `shared/damlnaut.ts` | `LEVELN_LEVEL_TAG`, the module, template and choice names, the fixture values, and one entry in `LEVEL_TAGS` |
| Backend | `server/ledgerContext.ts` | One entry in `LEVEL_FIXTURES` (what the curator seeds for a player) and the level number in `Level` / `LEVELS`. The `/api/levels/N/bootstrap` and `/verify` routes follow from that |
| Wallet client | `src/canton/liveWallet.ts` | Nothing: panels call `ledger.exercise(...)`, which gives each command a fresh id. Players exercise choices on seeded contracts; they do not create contracts |
| UI | `src/cases.ts`, `src/ui/Moves.tsx`, `src/useGame.ts` | A `CASES` entry (title, text, goal, hints and difficulty from 1 to 4; only what is shown before the solve) and an attack panel, both within the rules of section 4. Renaming a case changes its URL, and old links then open the home page |
| Package | `daml.yaml`, `packages/damlnaut-<version>.dar` | **Raise the version, rebuild with `./damlw build`, copy the DAR from `.daml/dist/` and commit it.** Railway builds from GitHub, where `.daml/` is not available. See "Package version" below |
| Changelog | `CHANGELOG.md` | One line under `[Unreleased]`, without naming the bug |

These go to the maintainers privately, never in the PR:

| Area | Where maintainers put it | What to send |
|---|---|---|
| Solution tests | `private/daml/daml/SolutionLevelN.daml` | Daml Script scenarios: the winning exploit, and every control that must not win |
| Answers | the `level-N` entry in `private/answers.json` | `expectedProof`, `flagValue` and `report` (`rootCause`, `fix`, `lesson`), in the shape of `answers.example.json` |
| Level notes | a section in `private/level-notes.md` | The flaw, the fix, what wins, and the source |

Maintainers add them to the private repository and update `LEVEL_ANSWERS` on the backend
before the PR is merged: once a level is in `LEVEL_TAGS`, the backend refuses to start
without its answers.

**Package version.** A new level is a new module in a new version of the `damlnaut`
package, and that version must be an upgrade of the one before it. Keep the previous DAR in
`packages/` and point `upgrades:` in `daml.yaml` at it:

```yaml
version: 1.1.0
upgrades: packages/damlnaut-1.0.0.dar
```

`daml.yaml` has no `upgrades:` line today because 1.0.0 is the first version of the package;
the next version must add it. An upgrade may not remove modules or data types, or change the
fields of existing ones, so leave the other levels alone. For the same reason, never build a
solution module into this package: it could not be taken out again, and a DAR carries its
source files, comments included.

Notes that save review time:

- **Unique command ids.** Canton rejects a repeated command id within its dedup window as
  `DUPLICATE_COMMAND`, even when the first attempt succeeded. Never use a fixed id.
- **Consuming choices remove the contract.** If a choice consumes the player's contract,
  decide explicitly what the UI does next. Do not let an effect re-run a bootstrap on
  every state change (that caused an infinite re-open bug in Level 1).
- **Read as the player, and keep it small.** Canton returns at most 200 contracts per call,
  so the backend reads one player's contracts and keeps those the curator signed. The
  curator must sign everything it has to verify, and the player must be able to see it.
- **Seed idempotently.** Bootstrap endpoints must be safe to call twice.
- Daml SDK is pinned to **3.4.10**, LF target 2.2 (`daml.yaml`). Do not bump it in a level PR.

---

## 6. Daml style

- Module and file names: `Damlnaut.LevelN` in `daml/Damlnaut/LevelN.daml`.
- Comments in the level file describe what the system is for, as its authors would have
  written them. Do not mark the flaw, name the missing check or say that the level is
  broken. Explain the flaw and the fix in the level notes you send privately.
- Do not leave a trace of the fix either, such as an unused variable or an error message
  for a check that is not there.
- Keep templates small. Use the fewest parties that make the bug real.
- Do not leave compiler warnings, unused imports or dead code.
- Choice and field names describe the domain, not the bug. Do not name a choice
  `VulnerableSettle`.

---

## 7. Tests and evidence (required)

Your solution tests need a Daml project of their own. Keep it at `private/daml/` in your
checkout: git ignores `private/`, and the maintainers' project has the same layout. Put the
scenarios in `private/daml/daml/SolutionLevelN.daml`, and this in `private/daml/daml.yaml`:

```yaml
sdk-version: 3.4.10
name: damlnaut-solutions
source: daml
version: 1.0.0
dependencies:
  - daml-prim
  - daml-stdlib
  - daml-script
data-dependencies:
  - ../../packages/damlnaut-<version>.dar
build-options:
  - --target=2.2
```

To play your level locally, the backend needs its answers. Run
`cp answers.example.json answers.local.json`, add your `level-N` entry, and leave the
placeholders for the levels you do not have. Git ignores that file too.

Run all of these before you open the PR:

```bash
./damlw build
cp .daml/dist/damlnaut-<version>.dar packages/
(cd private/daml && ../../damlw test)    # your scenarios: win passes, controls fail
npm ci
npm run typecheck
npm run build
```

`npm run ctf:test` builds the package and runs the tests in `private/daml/` when they exist.
It does not copy the DAR into `packages/`, which is the one the tests use.

CI runs `typecheck` and `build`. It does **not** run the Daml tests or the wallet flow, so
you must, and you must show it to the maintainers.

Send privately, with the solution (section 8):

1. The `./damlw test` output for your scenarios.
2. Evidence that the exploit works against a real ledger (a script that solves your level,
   or a screenshot of the solved level through the UI).
3. Evidence that the fix works: apply the fix locally and show the exploit now fails.
4. The control case result (the non-winning proof).

In the PR, say only that you have done these. Do not paste the output.

For a full local network, see `deploy/multi/README.md`.

---

## 8. Pull request style

**Branch name:** `feat/level-N-short-name`, for example `feat/level-5-night-shift`.
Use the case name, not the bug.

**One level per PR.** Keep refactors, dependency bumps and unrelated fixes in separate PRs.

**Title:** imperative, sentence case, no trailing period. Match the existing history.
Good: `Add Level 5: Night Shift`. Bad: `level 5 stuff`, or a title or commit subject that
names the bug.

**Commits:** imperative subject, 72 characters or fewer; explain the *why* in the body when
it is not obvious, without explaining the bug. Do not commit secrets, `answers.local.json`, `.env` files, `scratchpad.md` or `dist/`.

**Description:** use the template in `.github/PULL_REQUEST_TEMPLATE.md`. In short:

- *The level*: what its system is for and its difficulty, as a player sees it before solving
- *Private material*: that you have it ready and have run the checks in section 7
- *Screenshots* of the UI before the solve, light and dark if you touched styles

**No solution in the PR.** This repository is public, and a pull request stays readable after
it is edited or closed. The PR contains the level contract, the fixture seeding, the
pre-solve case text, the attack panel and the rebuilt DAR. It must **not** contain the
solution, the winning proof, the flag, the report text or any note on the flaw, in code,
comments, the description, commit messages or screenshots.

**Handing over the solution.** Say in the PR that you have the solution tests, the answers
entry, the level notes and the evidence from section 7. A maintainer will arrange a private
channel for them. Do not attach them or link to them from the PR.

---

## 9. What reviewers check

- The exploit works and nothing else wins (no second bug).
- The control case really fails, and the fix really closes the bug.
- Nothing a player sees before solving gives the answer away (section 4), and nothing in the
  PR does either (section 8).
- The solution tests, answers entry and level notes have arrived privately, and
  `LEVEL_ANSWERS` has the new entry before the merge.
- Commands use unique ids; consuming choices are handled; bootstrap is idempotent.
- DAR, types and docs are all updated together, and the new package version upgrades the
  previous one.
- No secrets, no unrelated changes.

---

## 10. Licensing and credit

Damlnaut is released under the [MIT License](LICENSE). By opening a pull request you
confirm that you wrote the work (or have the right to share it) and that it may be
released under the same MIT License.

Credit any source material in the level notes you send privately, not in the PR, the level
file or the case text: a source often names the bug. If you reuse
code or text from another project, keep that project's copyright and license notice
for those parts, and tell the maintainers first if the notice would give the level away.
