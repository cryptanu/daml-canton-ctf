# Damlnaut

Find the bug in the Daml. Damlnaut is a capture-the-flag game for Daml security:
you read a small flawed contract, exploit it on a live Canton ledger, and a
verifier contract mints you a flag.

**Play:** [damlnaut.up.railway.app](https://damlnaut.up.railway.app).
No account or wallet needed; your first move signs you in as a guest. The ledger
may sleep when nobody is playing and then takes about 20 seconds to wake.

**Watch:** [a 56-second walkthrough](docs/walkthrough.mp4) of how to play, with
captions in [SRT](docs/walkthrough.srt) and [VTT](docs/walkthrough.vtt). It gives away no
answers.

Want to add a case? See [CONTRIBUTING.md](CONTRIBUTING.md). Licensed under the
[MIT License](LICENSE).

## Cases

| # | Case | Difficulty |
|---|---|---|
| 0 | The bare proof | Warm-up |
| 1 | Settlement Day | Easy |
| 2 | Order Book | Easy |
| 3 | Prize Vault | Medium |
| 4 | The Relayer | Hard |

**Spoilers:** the winning moves, the flags and the reports are not in this repository
or in the page. The backend loads them from private configuration and sends a report
only to a guest who holds that case's flag. The contracts are public, because reading
them is the game. Older commits in the git history still contain the solutions, so stay
out of them if you want to solve the cases yourself.

## How it works

```text
browser ──► backend (Express)      seeds each case's contracts, runs the verifier,
   │            │                  signs guests in
   │            ▼
   │         Canton 3.4 (JSON Ledger API v2, never public, checks a token on every call)
   │            ▲
   └──────► Canton Wallet Gateway  signs in the guest, approves and submits
                                   every transaction the player makes
```

1. The curator (`damlnaut-issuer`) signs the vulnerable contracts.
2. The player exercises choices on them. Each attempt creates a `FlagProof`
   recording what happened. The curator signs it too, so a proof can only come
   from one of the curator's contracts, never from the player alone.
3. The backend asks the curator's `FlagIssuer` contract to check the proof. Only a
   correct exploit creates a `Flag`.

Signing in gives the player a token for their own party. Canton accepts that
token for that party only, and the backend's game API accepts it to know who is
asking. See [docs/security.md](docs/security.md).

## Run it locally

The full stack, wallet included, runs with Docker: see
[deploy/hosted/README.md](deploy/hosted/README.md). For UI work with
`npm run dev` (backend on 8787, Vite on 5173), point the page at a running stack.

The backend does not start without the level answers. Copy the example and fill it in,
or, if you have access to the private solutions repository, use its `answers.json`:

```bash
cp answers.example.json answers.local.json    # git ignores the copy
```

With the placeholders left in, the backend starts and the cases can be played, but no
move wins. `LEVEL_ANSWERS` (the JSON, or base64 of it) and `LEVEL_ANSWERS_FILE` (a path)
take the place of the local file when set. Then:

```sh
npm install
VITE_DAMLNAUT_API_BASE=http://localhost:8787 \
VITE_DAMLNAUT_WALLET_URL=http://localhost:3030/api/v0/dapp \
npm run dev
```

`DAML_JSON_API_URL` sets the ledger the backend uses (default
`http://localhost:7575`).

## Tests

```sh
npm run typecheck
npm run ctf:test    # builds the contract package, and runs the solution tests if you have them
```

The solution tests live in a separate private repository, for maintainers. Checked out
at `private/` (git ignores it), it adds two things:

- `private/daml/`: Daml Script tests of every exploit, and of controls that must not
  win. `npm run ctf:test` runs them when the folder is there.
- `private/scripts/demo-solve.mts`: signs in as a guest and solves every case against a
  running stack. It also checks that the wrong moves lose and that the ledger and the
  game API refuse callers who are not signed in. Run it from the repository root with
  `npx tsx private/scripts/demo-solve.mts`.

## Files

```text
daml/Damlnaut/LevelN.daml        the contracts players read, without notes on the bug
daml/Damlnaut/FlagIssuer.daml    proof, flag and verifier contracts
packages/                        built DARs, uploaded by the backend at boot

src/cases.ts                     case text and hints, shown before a solve
src/ui/Moves.tsx                 the attack panel of each case
src/useGame.ts                   player session and the sign-then-verify flow
src/canton/liveWallet.ts         wallet and ledger access
src/main.tsx, src/styles.css     pages and visual system

server/ledgerContext.ts          curator party, seeding and verification
server/answers.ts                loads the private answers: winning proofs, flags, reports
server/app.ts                    HTTP API
server/guestOidc.ts              guest sign-in for the wallet gateway
server/keys.ts                   the signing key that Canton and the API trust
shared/damlnaut.ts               constants and types used by both sides
answers.example.json             the shape of the answers file, with placeholders
deploy/railway/                  what production runs (docs/railway-runbook.md)
```

## Limits

This is a sandbox. Guests are anonymous, the wallet gateway keeps players' keys
on the server, and one signing key stands behind every identity, so do not reuse
this setup for anything of value. Known gaps are listed in
[docs/security.md](docs/security.md).

## Vercel deploy (deprecated)

> **Deprecated.** Hosting has moved to Railway (see
> [docs/railway-runbook.md](docs/railway-runbook.md)) and the Docker stacks under
> `deploy/`. The Vercel deployment is no longer maintained: its backend pointed at a
> tunnel to a developer laptop and is offline. The notes below are kept for reference
> only; `vercel.json` and `api/` will be removed in a later change.

The `api/` folder holds a Vercel entrypoint that re-exports the same
Express app used locally. The frontend static bundle from `npm run build`
is served from `dist/`.

Canton itself is not deployed to Vercel — Vercel functions can't host a
long-running Canton participant. During pre-launch you tunnel to a local
Canton with ngrok (or cloudflared, tailscale funnel); once the docker /
VPS story from the scratchpad lands, you point `DAML_JSON_API_URL` at
the hosted participant instead.

Deploy:

```sh
# 1. Local: keep the sandbox running.
./damlw build
canton sandbox --json-api-port 7575 --dar packages/damlnaut-1.0.0.dar

# 2. New terminal: tunnel Canton to a public HTTPS URL.
ngrok http 7575
# copy the https URL, e.g. https://abc123.ngrok-free.app

# 3. Deploy.
vercel                        # first push, sets up the project
vercel env add DAML_JSON_API_URL   # paste the ngrok URL
vercel env add LEVEL_ANSWERS       # base64 of the answers JSON
vercel --prod                 # publish
```

The old production URL (`https://daml-canton-ctf.vercel.app/`) is retired.
