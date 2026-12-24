# Changelog

All notable changes to this project will be documented here. Format loosely
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- **Fix "Login failed" for returning players.** One-click sign-in pressed Connect while the wallet gateway was still checking a stored sign-in. When that sign-in had no session left, the gateway then cleared the chosen network and the login failed on every try. The sign-in script now waits for that check to finish.
- **The answers are private.** The winning proofs, the flag values and the reports are no longer in this repository. The backend loads them at start from `LEVEL_ANSWERS`, a file named by `LEVEL_ANSWERS_FILE`, or a git-ignored `answers.local.json`, and does not start without them. `answers.example.json` shows the shape. **Deploying needs a new variable first:** `LEVEL_ANSWERS` on `backend`.
- **Reports come from the backend.** `POST /api/levels/{0-4}/verify` returns a `report` field, which is null unless the guest holds the flag for that level. The page bundle no longer contains report text or flag values, and `src/cases.ts` holds only what a player sees before solving.
- **Solutions moved to a private repository**, checked out at `private/` when present. It holds the Daml Script solutions and controls, the headless solve script and the level notes. `npm run ctf:test` builds the contract package and runs those tests only when the private checkout is there. `CONTRIBUTING.md` describes how to submit a level without putting its solution in the pull request.
- **New Daml package `damlnaut` 1.0.0**, in place of `daml-canton-ctf` 0.3.1. It contains only the contracts, with no scripts and no `daml-script` dependency; the old DARs, which embedded the solution sources, are deleted. It has a new name because an upgrade may not remove modules. On a ledger that ran the old package, flags already earned still count and still show; other old contracts are ignored and each case is seeded afresh on first use.
- **No more spoilers.** Cases 1–4 are renamed Settlement Day, Order Book, Prize Vault and The Relayer. The level sources no longer carry comments about the bug, and the case texts, goals, hints and labels no longer point at it. Proofs now record what happened in neutral words, and the verifier decides whether that wins. The explanation still appears in the report after a solve. The Daml package moves to 0.3.1, an upgrade of 0.3.0; flags stay the same. `CONTRIBUTING.md` has the rules for new cases.
- New `docs/walkthrough.mp4`: a 56-second narrated walkthrough of how to play, with caption files and a poster. It replaces the old video, which showed a case being solved.
- Difficulty is shown as a thunderbolt with four fill levels, and the note on what a case is based on is gone.
- The code pane scrolls on its own while the panel beside it stays in place. Hints pop out on the screen for 10 seconds instead of adding to the page, and "Attempts" is now called "Logs".
- **Security.** Canton now checks a token on every call to its ledger API and accepts only those the backend signs, so a signed-in guest can act and read as their own party and nobody else's. The game API requires the guest's sign-in and no longer takes a party from the request. Browser calls are limited to the game's own pages (`ALLOWED_ORIGINS`, `GATEWAY_ALLOWED_ORIGINS`). `/api/health` shows only what the page needs; the rest moved to `GET /api/admin/status`. Error replies no longer carry ledger internals. Hosted builds get a content security policy. The gateway image installs from a lockfile and the Canton download is checked against its sha256. See `docs/security.md`. **Deploying needs new variables first:** `LEDGER_JWKS_URL` on `canton` (it refuses to start without it on Railway), `GUEST_OIDC_PRIVATE_KEY` and `ALLOWED_ORIGINS` on `backend`.
- **Proofs can no longer be forged.** `FlagProof` is signed by the curator as well as the solver, `Level0Instance` by the curator, and a Level 1 `Position` is opened through the curator's `Market`. A player used to be able to create these alone. The Daml package moves to 0.3.0, an upgrade of 0.2.0. Flags stay; unfinished attempts and positions from 0.2.0 stop counting. Every level now has the same two calls, `POST /api/levels/{0-4}/bootstrap` and `/verify`.
- Fix: the game stopped working for everyone once the curator held more than 200 contracts (about 40 players), because the backend read all of them on every request and Canton answers at most 200. It now reads one player's contracts at a time.
- Typeface is IBM Plex Sans with IBM Plex Mono, and headings are semibold instead of extra bold.
- Waking from sleep is faster and rarer: the `canton` image starts from a class archive made at build time, the backend skips package uploads the ledger already has, and once woken the backend keeps the stack up for two hours (`STAY_AWAKE_MINUTES`).
- Request limits on the game API are per signed-in guest (`RATE_LIMIT_PER_MIN`), with a looser per-address limit in front, so a classroom behind one address can play. Sign-in attempts are limited too.
- New interface, "Audit Desk": a light workbench with the contract source beside the attack panel, a log of each move, hints, and a report with the root cause and fix after each solve. Every case can be read without signing in.
- One-click play: the first move signs the player in as a guest. With `VITE_DAMLNAUT_WALLET_URL` set, the wallet picker is skipped, and the gateway's login page connects by itself.
- Hosting can sleep when idle: Postgres now runs inside the `canton` service, the API waits for a sleeping ledger, and the page wakes the stack and keeps it awake only while in use. See "Moving from the old layout" in the Railway runbook.
- Add Levels 2–4. Each has Daml Script solutions and control cases, shared `/api/levels/{2,3,4}/bootstrap` and `/verify` endpoints, and one shared execution card in the UI. The Daml package moves to 0.2.0, an upgrade-compatible release checked against 0.1.0; `scripts/demo-solve.mts` now solves all five levels and checks every control case.
- Deprecate Vercel hosting. The README now points to the Railway deployment and marks the Vercel section as retired; `vercel.json` and `api/` stay for now and are scheduled for removal.
- Backend uploads every DAR in `packages/` and `.daml/dist/` to the participant at boot (`POST /v2/packages`), so a fresh Canton needs no `--dar` flag. Disable with `DAR_AUTO_UPLOAD=0`.
- `GET/POST /api/admin/packages` (bearer `ADMIN_TOKEN`) lists / re-uploads DARs to hot-swap levels.
- `/api/health` now reports Canton reachability and package count.
- Rate limit on `/api/levels/*` (`RATE_LIMIT_PER_MIN`, default 30) and JSON request logging.
- Add `@walletconnect/sign-client` + `@walletconnect/types` (optional peers of `@canton-network/dapp-sdk`); without them the production bundle crashed at load with an unresolved import.
- `scripts/demo-solve.mts`: headless end-to-end solve of Levels 0 and 1; `docs/walkthrough.mp4`: narrated platform walkthrough (since replaced).
- Upgrade `@canton-network/dapp-sdk` to 1.8.0: 1.4.0 lacked the origin-broadcast handshake that Wallet Gateway 1.12 login waits for, so the gateway popup hung on "Loading networks…".
- Remove retired stubs; add GitHub Actions typecheck + build.

## [0.2.0] — 2026-07-08

Move the entire Level 0 loop off the mock provider onto a real Canton
localnet, replace the vendor wallet-SDK with the Daml SDK JSON Ledger API v2,
give the frontend a real local session wallet, and slim the UI so nothing
about the wallet takes a modal-sized bite of the screen.

### Added

- **Daml SDK client** (`shared/jsonLedgerApi.ts`). A minimal typed client for
  Canton's JSON Ledger API v2: `POST /v2/parties`,
  `POST /v2/commands/submit-and-wait`, `POST /v2/state/active-contracts`,
  `GET /v2/state/ledger-end`. Same surface on server and browser.
- **Backend issuer wallet** (`server/ledgerContext.ts`). On boot, resolves
  or allocates a stable `damlnaut-issuer` party and seeds a `FlagIssuer`
  for `level-0`. Caches the CID. `verifyLevel0` exercises `IssueFlag`
  against the player's on-ledger `FlagProof`.
- **JSON Ledger API reverse proxy** (`server/index.ts`, mounted at
  `/api/ledger`). Canton's JSON API does not emit CORS headers; the
  browser goes through the backend so everything stays same-origin.
- **Local session wallet.** `POST /api/wallet/connect` allocates a fresh
  player party with a 6-char base36 random suffix; browser saves the
  party id to `localStorage['damlnaut:wallet:v1']`. On subsequent visits,
  `POST /api/wallet/resume` verifies the party still exists on the
  participant and rebuilds the client transparently. Same laptop, same
  browser, same party across refreshes and restarts of the backend.
- **Solved-state rehydration.** `bootstrapLevel0` queries for an existing
  `Flag` visible to the player before touching the instance; if found,
  the level jumps straight to `solved` with the stored flag value —
  no wasted create.
- **Stale-instance guard on solve.** `SubmitLevel0` is a consuming choice,
  so the instance is archived on the first solve. Retrying now re-checks
  the ledger and rebootstraps in-place instead of 404-ing on the archived
  contract id.
- **Compact wallet chip.** Replaces the old 3-column wallet-dock card.
  Dot + network + short party id + × in the masthead. Idle/connecting/
  connected/error visually distinct via dot colour. Tooltip labels the
  wallet honestly as a *local session wallet* — not external signing.
- **`CHANGELOG.md`** — this file.
- **`typecheck` npm script** so CI (or you) can run `npm run typecheck`.

### Changed

- Frontend now uses `@daml/types` for primitive types and the local
  `jsonLedgerApi` client for everything else. `main.tsx`, `damlLedger.ts`
  and the level components read like idiomatic Daml SDK code
  (`ledger.create`, `ledger.exercise`, `ledger.query`).
- `WalletConnectResponse.jsonApiUrl` now points at the backend's proxy
  mount, not Canton directly, so browsers never see CORS.
- Player party hint is `${hint}-${randomSuffix}` instead of an incrementing
  counter, so `POST /v2/parties` no longer collides after backend restart.
- Backend endpoint `POST /api/wallet/resume` short-circuits with a 400 on
  missing party before touching Canton — malformed requests get a clean
  error even when the sandbox is down.
- `README.md` rewritten around the localnet architecture, three-terminal
  dev workflow, and full Level 0 flag submission walkthrough.
- `tsconfig.json` now includes `shared/` and `server/`; `ignoreDeprecations:
  "6.0"` silences the deprecated `moduleResolution=node10` warning until
  a bigger tsconfig sweep.

### Removed

- `@canton-network/dapp-sdk` and `@canton-network/core-splice-provider`.
  The dApp-SDK is a wallet-connect protocol layer that expects a real
  wallet provider on the other side — we don't have one yet, and Anu
  wanted the Daml SDK path instead.
- `@daml/ledger` (npm v2.10). Speaks the deprecated JSON API v1;
  Canton 3.4 only exposes v2. Kept `@daml/types` for `Party`/`Text`
  semantic labels.
- `src/canton/mockProvider.ts` and `server/mockLedger.ts` — retired to
  stubs (`export {}`) so any lingering imports break loudly. Delete
  cleanly with `git rm` when convenient.
- `.wallet-dock`, `.wallet-copy`, `.wallet-meta`, `.wallet-pill`,
  `.wallet-actions` and their mobile media-query rules — replaced by the
  much smaller `.wallet-chip` family.

### Fixed

- **CORS-blocked ledger reads.** Browser calls to `http://localhost:7575`
  now go through `http://localhost:8787/api/ledger/*`, resolving the
  `Failed to fetch` on Level 0 bootstrap right after connect.
- **`Party already exists` on reconnect after backend restart.** Random
  party suffix instead of the `connectSeq` counter that reset to 0 on
  every backend boot and collided with previously-allocated parties.
- **`CONTRACT_NOT_FOUND` on solve retry.** Consuming `SubmitLevel0`
  archives the instance; the frontend now revalidates before every
  submit and re-bootstraps if the cached CID is gone.
- **Stale proof/flag/updateId after refresh.** `bootstrapLevel0`'s success
  path now writes a complete state object instead of spreading `current`,
  so the UI trail is reset alongside the new instance.

### Notes

- This is still a **local session wallet**, not external signing. The party
  is allocated by the backend; there is no keypair on the client. Same
  browser gets the same party back, but different browsers or another
  device do not. External signing is a separate track — see the About
  view in-app for the exact caveat.
- Runs against a Canton 3.4 sandbox with no auth. Terminal 1:
  `./damlw build && canton sandbox --json-api-port 7575 --dar .daml/dist/daml-canton-ctf-0.1.0.dar`.
  Terminal 2: `npm run dev`.

## [0.1.0] — earlier

Initial CTF-dapp branch: mock Canton wallet provider (`@canton-network/
dapp-sdk`), in-memory `MockLedger`, three-column wallet dock, level list,
Level 0 detail view. Frontend + backend loop working end-to-end against
mocks. Daml Script regression under `daml/Solution.daml`.

[0.2.0]: https://github.com/cryptanu/daml-canton-ctf/compare/CTF-dapp...feat/local-session-wallet
[0.1.0]: https://github.com/cryptanu/daml-canton-ctf/tree/CTF-dapp
