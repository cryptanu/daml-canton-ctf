# Railway deployment runbook

Runs Damlnaut on Railway as four services built from this GitHub repo: `canton`
(with its Postgres inside), `backend`, `gateway` and the static frontend. All four
can sleep when nobody is playing, which is what keeps the bill low.

**Verified locally** in a Railway-style topology: fresh boot, moving an existing
Postgres volume into the `canton` service without losing the ledger, and all five
cases solved through the browser, starting from a stopped ledger.

**Not verified:** sleeping and waking on Railway itself.

## Why these Dockerfiles

Railway builds from GitHub, so nothing local can be mounted:

- The Canton JAR is downloaded at image build time from the public Canton
  3.4.10 open-source release (it matches `daml.yaml`'s SDK 3.4.10).
- The DAR is committed at `packages/daml-canton-ctf-0.1.0.dar` (`.gitignore`
  excepts it). **Rebuild with `./damlw build`, copy into `packages/`, and
  commit it whenever the Daml sources change.** The backend uploads it at boot.
- There is no `depends_on`: the backend retries until Canton's synchronizer is connected.

## 1. Push the branch

Railway deploys from GitHub, so the commits must be pushed first (the repo is
`cryptanu/daml-canton-ctf`, branch `live-wallet-flow`). Merge to `main` if you
want Railway to track `main`.

## 2. Create the project and services **[verify]**

New Project -> Deploy from GitHub repo -> select the repo. Create the services
from the same repo and name them exactly as below (variable references use
these names):

| Service | Root Directory | Dockerfile | Public domain | Volume |
|---|---|---|---|---|
| `canton` | `/` | set `RAILWAY_DOCKERFILE_PATH=deploy/railway/canton/Dockerfile` | **No** | mount `/var/lib/postgresql/data` |
| `backend` | `/` | set `RAILWAY_DOCKERFILE_PATH=deploy/railway/backend/Dockerfile` | **Yes** | none |
| `gateway` | `/` | set `RAILWAY_DOCKERFILE_PATH=deploy/railway/gateway/Dockerfile` | **Yes** | mount `/gw/data` |

Never give `canton` a public domain. Canton's JSON API is
unauthenticated.

## 3. Variables

Use Railway reference variables so values stay in sync.

`canton`
```
POSTGRES_PASSWORD=<random>
```
Postgres listens only inside the container. The service refuses to start without
its volume, so a forgotten volume cannot silently wipe the ledger. If
`POSTGRES_HOST` is set, `canton` uses that external Postgres instead (the old
layout; see "Moving from the old layout").

`backend`
```
DAML_JSON_API_URL=http://${{canton.RAILWAY_PRIVATE_DOMAIN}}:7575
ADMIN_TOKEN=<random>
GUEST_OIDC_ISSUER=https://<backend-domain>/oidc
GUEST_OIDC_REDIRECT_ORIGINS=https://<gateway-domain>
GUEST_OIDC_PRIVATE_KEY=<see below>
```
Without `GUEST_OIDC_PRIVATE_KEY` the backend makes a new key at every start, and
every guest loses their account whenever it restarts or sleeps. Create one with:
```sh
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 | base64 -w0
```
(`PORT` is injected by Railway; the app uses it.)

`gateway`
```
LEDGER_API_URL=http://${{canton.RAILWAY_PRIVATE_DOMAIN}}:7575
GATEWAY_CLIENT_SECRET=<random>
GATEWAY_ALLOWED_ORIGINS=https://<your-frontend-origin>
GATEWAY_PUBLIC_URL=https://<gateway-domain>
GUEST_OIDC_ISSUER=https://<backend-domain>/oidc
```
Do not change `LEDGER_API_URL` later: the gateway resets its accounts when it changes.

`GATEWAY_PUBLIC_URL` is required behind Railway's proxy: without it the gateway
advertises `http://localhost:<PORT>/login/` and the wallet popup opens the wrong page.


Deploy order: `canton`, then `backend` and `gateway`.
Canton takes a few minutes the first time (it initialises its synchronizer).

## 4. Check it

```sh
curl -s https://<backend-domain>/api/health | python3 -m json.tool
```

Expect `canton.reachable: true`, `issuerReady: true`, `bootError: null`, both
`level-0` and `level-1` in `flagIssuers`. If `bootError` mentions a missing
synchronizer, wait and re-check. The backend retries on its own.

```sh
curl -s -o /dev/null -w "%{http_code}\n" https://<gateway-domain>/login/              # 200
curl -s -o /dev/null -w "%{http_code}\n" https://<backend-domain>/api/admin/packages  # 401
curl -s -H "Authorization: Bearer <ADMIN_TOKEN>" https://<backend-domain>/api/admin/packages
```

## 5. Frontend

Build variables:
```
VITE_DAMLNAUT_API_BASE=https://<backend-domain>
VITE_DAMLNAUT_WALLET_URL=https://<gateway-domain>/api/v0/dapp
```
With the wallet URL set, players skip the wallet picker. `auto-login.js`, added to the
gateway's login page at start, also skips its network choice, but only for pages listed in
`GATEWAY_ALLOWED_ORIGINS`. Set that to the frontend's origin; with `*`, any website can
use the wallet and one-click sign-in is off. If a new gateway version
changes that page, players see the normal form and press Connect themselves.

Check it: open a case, make a move, approve in the wallet window.

## Sleeping

Turn on Serverless for `canton`, `backend`, `gateway` and the frontend. A service
sleeps after its outgoing traffic stops for a few minutes. An open page keeps the
stack awake while someone is using it, and stops after 20 idle minutes. A visit wakes
everything; the page shows "Ledger is waking up" meanwhile.

Anything that polls `/api/health`, such as an uptime monitor, keeps the stack awake
and brings back the full cost.

## Moving from the old layout

The old layout ran `postgres` as its own service. To move without losing the ledger:

1. Back up the `postgres` volume.
2. Set `GUEST_OIDC_PRIVATE_KEY` on `backend`.
3. Give `canton` its own literal `POSTGRES_PASSWORD` (the current value).
4. Stop `canton`, then `postgres`. Two Postgres servers must never share the volume.
5. Move the volume to `canton` at `/var/lib/postgresql/data`.
6. Remove `POSTGRES_HOST` from `canton` and deploy it.
7. Check section 4 and solve a case, then turn on Serverless.
8. Delete the `postgres` service once you are happy.

## 6. Operations

| Task | How |
|---|---|
| Logs | Railway service -> Deployments -> View logs |
| Add/update a level | Rebuild the DAR, commit `packages/*.dar`, push; `backend` redeploys and re-uploads. Or POST `/api/admin/packages` after the DAR is in the image |
| Restart | Redeploy the service. Restarting `canton` is safe: state lives on its volume |
| Backups | Back up the `canton` volume and `gateway` volume. Use Railway's volume backups if available **[verify]**, plus `pg_dumpall` from a shell |
| Wipe | Deleting the `canton` volume deletes the ledger, parties and flags |

## 7. Risks to check before sharing the link

- **Private networking addressing [verify]:** Canton binds `0.0.0.0`. If Railway's
  private network is IPv6-only for your environment, the backend and gateway
  cannot reach it. Check Railway's networking docs; if needed, bind Canton to
  `::` or add `-Djava.net.preferIPv6Addresses=true` via `JAVA_OPTS`.
- **Memory:** on the Free plan (1 GB per service) Canton only ran with
  `JAVA_OPTS=-Xmx320m -XX:MaxMetaspaceSize=460m -XX:ReservedCodeCacheSize=32m -Xss256k
  -XX:MaxDirectMemorySize=48m -XX:+UseSerialGC`. Smaller metaspace caps crash-loop with
  `OutOfMemoryError: Metaspace`. It is tight; a paid plan with 3-4 GB and `-Xmx2g` is safer.
- **Cost:** Canton uses about 1.2 GB, so an always-awake stack costs roughly $17 a
  month. Keep sleeping on.
- **Auth:** guests share one participant and Canton has no auth.
  Acceptable for a private demo only. Replace with a real identity provider
  and send a token from `LedgerContext` before a public link.
- **CORS:** backend CORS allows any origin. Restrict it to the frontend.
- **Rate limit:** `TRUST_PROXY_HOPS` defaults to 1. Railway adds proxy hops,
  so verify two clients from different IPs get separate buckets.
