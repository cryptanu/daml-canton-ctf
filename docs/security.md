# Security model

Damlnaut hosts deliberately vulnerable contracts. The bugs in `daml/Damlnaut/Level*.daml`
are the game. Everything around them should hold: a player must not be able to
win without the exploit, act for another player, or damage the deployment.

## Who can do what

| Caller | Proves who they are with | May |
|---|---|---|
| Guest (a player) | An access token from the backend's sign-in (`/oidc`), valid 8 hours | Act and read on the ledger as their own party. Call `/api/levels/*` for themselves |
| Backend | Short-lived tokens it signs for the `participant_admin` ledger user | Create guests, upload packages, act as the curator, read any party's contracts |
| Operator | `ADMIN_TOKEN` | `/api/admin/*` |
| Anyone else | Nothing | Read `/api/health`, start a guest sign-in |

One RSA key (`GUEST_OIDC_PRIVATE_KEY`) signs all of these tokens. Canton reads the
public half from the backend's `/oidc/jwks` and accepts nothing else. Whoever
holds the private key controls the ledger, so it lives only in that variable.

## What stops a forged win

- `FlagProof` is signed by the curator and the solver. A player cannot create one
  alone; it can only come out of a choice on a contract the curator signed.
- Every fixture a player starts from (`Level0Instance`, `Market`, `Order`,
  `Holding`, `PrizeVault`, `Gateway`) is created by the curator. A `Position` is
  opened through the curator's `Market`.
- The backend only counts contracts the curator signed, and `IssueFlag` checks
  the proof's fields on the ledger.
- The solution tests hold `submitMustFail` cases for creating these contracts
  directly. They are in the private repository, under `private/daml/daml/` when it is
  checked out.

## Where the answers are

- The winning proofs, the flag values and the reports are not in this repository or in
  the page. The backend loads them at start (`server/answers.ts`) from `LEVEL_ANSWERS`,
  or from a file, and refuses to start without them.
- A report leaves the backend only in the reply to `POST /api/levels/N/verify`, and only
  when the guest holds the flag for that level.
- Treat `LEVEL_ANSWERS` as a secret: seal the variable and keep it out of logs.

## What stops one player acting for another

- Canton's ledger API has an auth service (`deploy/railway/canton/entrypoint.sh`,
  `deploy/hosted/storage.conf`). A guest's token names their ledger user, and
  that user has rights for one party. On Railway the `canton` service refuses to
  start without `LEDGER_JWKS_URL`.
- The game API takes the player from the token, never from the request.
- The wallet gateway and the backend accept browser calls only from the pages
  listed in `GATEWAY_ALLOWED_ORIGINS` and `ALLOWED_ORIGINS`. One-click sign-in
  runs only for a page on that list.

`private/scripts/demo-solve.mts` (in the private repository) checks the locked doors
on a running stack: no token, a tampered token, and a guest asking for an
operator-only request.

## Known gaps

- **Cost and abuse.** Anyone can create guests, limited to 20 an hour per address
  (`GUEST_SIGNUPS_PER_HOUR`). The limits are kept in memory and reset when the
  backend restarts or sleeps. There is no bot check, and old guests are never
  removed. Set a hard spending limit with the host.
- **Health polling keeps a sleeping stack awake.** That is how the page wakes it,
  so it cannot be closed off; it costs money, not data.
- **Shared participant.** All players are on one participant run by the operator,
  and the gateway holds their keys. A guest cannot read another's contracts, but
  the operator can read everything.
- **Old answers are in the git history.** Commits from before the answers were made
  private still contain the solutions, the flag strings and the report text, unless the
  history is rewritten. Knowing a flag string proves nothing: only the `Flag` contract
  on the ledger proves a solve.
- **The contracts are public.** Players have to read them, so anyone can work out an
  answer from the source and publish it.
- **Framing.** The content security policy is written into the page, where
  `frame-ancestors` has no effect. The page signs nothing itself (the wallet window
  does, and it forbids framing), but set `X-Frame-Options: DENY` at the host if you can.
- **Base images** are pinned by tag, not by digest, in `deploy/railway/`.
- **`deploy/multi`** (two participants) runs without ledger auth and is for local
  demonstrations only.

## Reporting a problem

Open a GitHub issue for bugs in the game. For something that lets a player affect
other players or the deployment, contact the maintainer privately first.
