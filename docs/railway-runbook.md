# Railway deployment runbook

Runs Damlnaut on Railway as four services built from this GitHub repo: `canton`
(with its Postgres inside), `backend`, `gateway` and the static frontend. All four
can sleep when nobody is playing, which is what keeps the bill low.

**Verified locally** in a Railway-style topology: fresh boot, moving an existing
Postgres volume into the `canton` service without losing the ledger, and all five
cases solved through the browser, starting from a stopped ledger.

**Not verified:** sleeping and waking on Railway itself, and ledger auth on Railway
(it is verified in the same containers locally).

## Why these Dockerfiles

Railway builds from GitHub, so nothing local can be mounted:

- The Canton JAR is downloaded at image build time from the public Canton
  3.4.10 open-source release (it matches `daml.yaml`'s SDK 3.4.10).
- The DARs are committed under `packages/` (`.gitignore` excepts them). **Rebuild with `./damlw build`, copy into `packages/`, and
  commit it whenever the Daml sources change.** The current one is
  `packages/damlnaut-1.0.0.dar`. The backend uploads it at boot.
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

Never give `canton` a public domain. Its ledger API checks tokens (section 3), but
nothing outside the project needs to reach it.

## 3. Variables

Use Railway reference variables so values stay in sync.

`canton`
```
POSTGRES_PASSWORD=<random>
LEDGER_JWKS_URL=https://<backend-domain>/oidc/jwks
```
`LEDGER_JWKS_URL` is where Canton gets the public key it checks every caller's token
against. The service refuses to start without it.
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
ALLOWED_ORIGINS=https://<your-frontend-origin>
LEVEL_ANSWERS=<see below>
```
`LEVEL_ANSWERS` holds what wins each level, the flags and the reports. None of it is in
this repository, and the backend refuses to start without it. The value is base64 of
`answers.json` from the private solutions repository, checked out at `private/`:
```bash
base64 -w0 private/answers.json
```
Without access to that repository, fill in a copy of `answers.example.json` and encode
that. Set the variable before you deploy a version that needs it, seal it, and redeploy
`backend` after every change to it.

`GUEST_OIDC_PRIVATE_KEY` signs every sign-in and every call the backend makes to
Canton. Whoever has it controls the ledger: seal the variable and never put it in the
repository. Without it the backend makes a new key at every start, and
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

Expect `awake: true` and `issuerReady: true`. If not, the operator's view says why:

```sh
curl -s -H "Authorization: Bearer <ADMIN_TOKEN>" https://<backend-domain>/api/admin/status | python3 -m json.tool
```

Expect `canton.reachable: true`, `bootError: null` and `level-0` to `level-4` in
`flagIssuers`. A `bootError` with `401` means Canton does not accept the backend's key:
check `LEDGER_JWKS_URL` and that both services were deployed. If it mentions a missing
synchronizer, wait and re-check. The backend retries on its own.

If the backend does not answer at all, read its log: `The level answers ...` means
`LEVEL_ANSWERS` is missing or incomplete.

Then check the locks and a full play-through (it creates one guest). The script,
`private/scripts/demo-solve.mts`, is in the private repository and not in the image, and
it talks to the ledger directly, which only the private network can reach. So copy it
into the running `backend` container and run it there **[verify]**:

```bash
railway ssh --service backend "mkdir -p private/scripts && echo $(base64 -w0 private/scripts/demo-solve.mts) | base64 -d > private/scripts/demo-solve.mts"
railway ssh --service backend "BACKEND_URL=https://<backend-domain> GATEWAY_URL=https://<gateway-domain> npx tsx private/scripts/demo-solve.mts"
```

The copy is gone after the next deploy. Then check the gateway and the operator routes:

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

Turn on Serverless for `canton`, `backend`, `gateway` and the frontend, then deploy
each one: the setting only applies to a container made after it was set. A service
sleeps 5 to 10 minutes after its traffic stops. A visit wakes everything; the page
shows "Ledger is waking up" meanwhile.

Waking is a cold start, so two things keep it rare and short:

- Once woken, the backend keeps the ledger and the gateway up for two hours
  (`STAY_AWAKE_MINUTES` on `backend`, default 120; 0 turns it off). An open page
  extends that while someone is playing, and stops after 20 idle minutes.
- The `canton` image starts its JVM from a class archive made at build time
  (`deploy/railway/canton/build-class-archive.sh`) and the backend skips package
  uploads the ledger already has.

Each wake therefore costs about two hours of running time for the three services.

Anything that polls `/api/health`, such as an uptime monitor, keeps the stack awake
and brings back the full cost.

## Moving from the old layout

The old layout ran `postgres` as its own service. To move without losing the ledger:

1. Back up the `postgres` volume. Volume backups need a Pro workspace; without one,
   set `LEDGER_SAFETY_COPY=1` on `canton` for the first deploy in step 6. It copies the
   database to a folder beside it before Postgres opens it. Once step 7 passes, set it
   to `remove`, deploy `canton` again, and delete the variable.
2. Set `GUEST_OIDC_PRIVATE_KEY`, `ALLOWED_ORIGINS` and `LEVEL_ANSWERS` on `backend`, and `LEDGER_JWKS_URL` on `canton`.
3. Give `canton` its own literal `POSTGRES_PASSWORD` (the current value).
4. Stop `canton`, then `postgres`. Two Postgres servers must never share the volume.
5. Move the volume to `canton` at `/var/lib/postgresql/data`. Railway then redeploys
   both services by itself. The `postgres` one comes back as an empty, unused database:
   stop it again.
6. Remove `POSTGRES_HOST` from `canton` and deploy it.
7. Check section 4 and solve a case, then turn on Serverless.
8. Delete the `postgres` service once you are happy.

## 6. Operations

| Task | How |
|---|---|
| Logs | Railway service -> Deployments -> View logs |
| Add/update a level | Update `LEVEL_ANSWERS` on `backend` first: a new level without its entry stops the backend from starting. Then rebuild the DAR, commit `packages/*.dar`, push; `backend` redeploys and re-uploads. Or POST `/api/admin/packages` after the DAR is in the image |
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
- **Auth:** see [security.md](security.md) for what is enforced and the known gaps.
- **Spending:** set a hard usage limit on the Railway workspace. Guest sign-up is open.
- **Rate limit:** `TRUST_PROXY_HOPS` defaults to 1. Railway adds proxy hops,
  so verify two clients from different IPs get separate buckets. If they share one,
  only 20 new guests an hour can sign up in total.
