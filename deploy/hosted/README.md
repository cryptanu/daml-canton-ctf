# Hosted Damlnaut stack

Docker Compose: Postgres-backed Canton (sandbox bootstrap, SDK 3.4.10), the
Damlnaut backend, a Wallet Gateway (1.12.0, hashing scheme V2 to match Canton
3.4) and Caddy. Verified locally on Apple Silicon: full Level 0 + Level 1 solve
inside the stack, and issuer/parties preserved across `down` + `up`.
Not verified: a public VM, real DNS/TLS, a browser wallet through Caddy.

## Run

```sh
./damlw build                              # writes damlnaut-1.0.0.dar; the backend image bakes .daml/dist/*.dar
cp deploy/hosted/.env.example deploy/hosted/.env   # fill in secrets, LEVEL_ANSWERS, CANTON_JAR
docker compose -p damlnaut -f deploy/hosted/compose.yaml \
  --env-file deploy/hosted/.env up -d --build
```

`LEVEL_ANSWERS` holds what wins each level, the flags and the reports. They are not in
this repository, and the backend refuses to start without them. Use the output of:

```bash
base64 -w0 private/answers.json    # from the private solutions repository
```

Without access to that repository, fill in a copy of `answers.example.json` and encode
that. To mount a file into the `backend` container instead, set `LEVEL_ANSWERS_FILE` to its
path there and remove the `LEVEL_ANSWERS` line from `compose.yaml`.

Delete any `daml-canton-ctf-*.dar` left in `.daml/dist/` by an older checkout before you
build the image: those contain the old solutions and would be uploaded too.

Docker Desktop on macOS cannot bind-mount files under `~/Documents` (TCC).
If you hit `operation not permitted`, copy `compose.yaml init.sql storage.conf
Caddyfile .env` to a directory outside Documents and add `REPO_ROOT=/abs/path/to/repo`
to its `.env`. The Docker CLI also needs `/Applications/Docker.app/Contents/Resources/bin`
on PATH if `docker-credential-desktop` is not found.

- `api.<host>` -> backend (`/api/health`, `/api/levels/*`, `/api/admin/*`)
- `wallet.<host>` -> Wallet Gateway (login UI and dApp API)
- Canton's JSON API is **not** published. Only Caddy listens (`HTTP_PORT`, `HTTPS_PORT`).
- Set `API_SITE`/`WALLET_SITE` to real domains for automatic TLS.

## What the backend does at boot

Loads the level answers and exits if they are missing or incomplete. Then it retries
until Canton has a connected synchronizer, uploads the DAR, allocates
the issuer, seeds one FlagIssuer per level and creates the `damlnaut-user`
participant user the gateway grants party rights to.

## Before this is public

- Players sign in to the gateway as guests through the backend's minimal OIDC
  provider (`server/guestOidc.ts`, routes under `/oidc`): each browser gets its
  own `guest-…` ledger user, kept in a signed cookie, with no secret in the
  browser. Set `GUEST_OIDC_PRIVATE_KEY` so guest ids survive restarts.
  `GATEWAY_CLIENT_SECRET` is now used only for the gateway's own admin access
  to Canton. Guest sign-up is rate-limited per IP (`GUEST_SIGNUPS_PER_HOUR`).
- The gateway rebuilds its store when its bootstrap config changes
  (`data/bootstrap.sha256`); wallet records are dropped, parties stay on Canton.
- Canton accepts only tokens signed with `GUEST_OIDC_PRIVATE_KEY` (the stack does
  not start without it). See `docs/security.md`.
- Set a real `ADMIN_TOKEN`, and set `GATEWAY_ALLOWED_ORIGINS` and `ALLOWED_ORIGINS`
  to your frontend's address.
- Point the frontend at the API (`VITE_DAMLNAUT_API_BASE`) and at the gateway's
  dApp API (`VITE_DAMLNAUT_WALLET_URL`, e.g. `https://wallet.example/api/v0/dapp`)
  so the wallet picker offers it by default.
- Single VM, no backups: snapshot the `ledger-data` and `gateway-data` volumes.
