// Headless player: signs in as a new guest, solves every level against a
// running stack, and checks that each wrong path and each locked door holds.
// End-to-end smoke test:  npx tsx scripts/demo-solve.mts
//
// It takes the same road as a browser: the backend's guest sign-in gives an
// access token, and that token is all the player has, both for the game API
// and for the ledger.
import { createHash, randomBytes } from 'node:crypto';
import { byPackageName } from '../shared/damlnaut.js';
import { JsonApiClient } from '../shared/jsonLedgerApi.js';

const API = process.env.DAML_JSON_API_URL ?? 'http://localhost:7575';
const BACKEND = process.env.BACKEND_URL ?? 'http://localhost:8787';
// Sign-in redirects to the gateway; the address only has to be one the backend allows.
const GATEWAY = (process.env.GATEWAY_URL ?? 'http://localhost:3030').replace(/\/$/, '');
// In a multi-participant setup the player lives on PLAYER_JSON_API_URL (participant2).
const PLAYER_API = process.env.PLAYER_JSON_API_URL ?? API;

const step = (m: string) => console.log(`\n\x1b[36m▶ ${m}\x1b[0m`);
const failures: string[] = [];
const expect = (ok: boolean, what: string) => {
  console.log(`  ${ok ? '✓' : '✘'} ${what}`);
  if (!ok) failures.push(what);
};

/** Guest sign-in, as the gateway does it: authorization code with PKCE. */
async function signIn(): Promise<{ token: string; userId: string }> {
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: 'damlnaut-web',
    redirect_uri: `${GATEWAY}/callback/`,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    scope: 'openid daml_ledger_api',
  });
  const redirect = await fetch(`${BACKEND}/oidc/authorize?${query}`, { redirect: 'manual' });
  const code = new URL(redirect.headers.get('location') ?? 'http://none').searchParams.get('code');
  if (!code) throw new Error(`sign-in did not return a code (HTTP ${redirect.status})`);
  const response = await fetch(`${BACKEND}/oidc/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: 'damlnaut-web',
      redirect_uri: `${GATEWAY}/callback/`,
      code_verifier: verifier,
    }),
  });
  const { access_token: token } = (await response.json()) as { access_token: string };
  const { sub } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { sub: string };
  return { token, userId: sub };
}

const health = (await (await fetch(`${BACKEND}/api/health`)).json()) as { issuer: string };
const { token, userId } = await signIn();
const c = new JsonApiClient({ baseUrl: PLAYER_API, token });
const [player] = await c.userActAsParties(userId);
step(`signed in as ${userId}, playing as ${player.slice(0, 32)}…  curator ${health.issuer.slice(0, 24)}…`);

const post = async (path: string, bearer: string | null = token) => {
  const response = await fetch(`${BACKEND}${path}`, { method: 'POST', headers: bearer ? { authorization: `Bearer ${bearer}` } : {} });
  return { status: response.status, ...((await response.json()) as any) };
};
const status = async (url: string, bearer?: string) =>
  (await fetch(url, { headers: bearer ? { authorization: `Bearer ${bearer}` } : {} })).status;
const exercise = (id: string, target: { templateId: string; contractId: string }, choice: string, choiceArgument: unknown) =>
  c.submitAndWait({
    userId,
    commandId: `${id}-${Date.now()}`,
    actAs: [player],
    commands: [{ ExerciseCommand: { templateId: byPackageName(target.templateId), contractId: target.contractId, choice, choiceArgument: choiceArgument as Record<string, unknown> } }],
  });
const boot = async (n: number) => (await post(`/api/levels/${n}/bootstrap`)).contracts as any[];
const verify = (n: number) => post(`/api/levels/${n}/verify`);
const ofTemplate = (cs: any[], ent: string) => cs.filter((x) => x.templateId.endsWith(`:${ent}`));

step('LOCKED DOORS — who may call what');
expect((await post('/api/levels/0/bootstrap', null)).status === 401, 'game API refuses a call with no sign-in');
expect((await post('/api/levels/0/bootstrap', `${token.slice(0, -4)}AAAA`)).status === 401, 'game API refuses a tampered sign-in');
expect((await status(`${PLAYER_API}/v2/state/ledger-end`)) === 401, 'ledger refuses a call with no token');
expect((await status(`${PLAYER_API}/v2/state/ledger-end`, token)) === 200, 'ledger accepts the guest for its own reads');
expect((await status(`${PLAYER_API}/v2/users`, token)) === 403, 'ledger refuses the guest an operator-only request');

step('LEVEL 0 — submit the instance the curator seeded');
const instance = ofTemplate(await boot(0), 'Level0Instance')[0];
await exercise('l0-submit', instance, 'SubmitLevel0', {});
const v0 = await verify(0);
expect(v0.verified, `level 0 solved → ${v0.flag?.payload?.value ?? v0.message}`);

step('LEVEL 1 — Settlement Day');
const settle = async (from: string, to: string, size = '1.0') => {
  let l1 = await boot(1);
  const market = (name: string) => ofTemplate(l1, 'Market').find((m) => m.payload.symbol === name);
  await exercise('l1-open', market(from), 'Open', { size, instanceId: `demo-l1-${from}-${to}`.toLowerCase() });
  l1 = await boot(1);
  await exercise('l1-settle', ofTemplate(l1, 'Position')[0], 'Settle', { marketCid: market(to).contractId });
  return verify(1);
};
for (const [from, to, size, profit] of [
  ['ALPHA', 'ALPHA', '1.0', '0.0'],
  ['ALPHA', 'ALPHA', '1000.0', '0.0'],
  ['BETA', 'BETA', '1.0', '0.0'],
  ['ALPHA', 'GAMMA', '1.0', '11.5'],
]) {
  const control = await settle(from, to, size);
  const proof = control.proof?.payload?.proof;
  expect(!control.verified && proof === `profit:${profit}`, `control (${from} to ${to}, size ${size}) rejected → ${proof}`);
}
const v1 = await settle('ALPHA', 'BETA');
expect(v1.verified, `exploit (ALPHA to BETA) solved → ${v1.flag?.payload?.value ?? v1.message}`);

step('LEVEL 2 — Order Book');
let orders = ofTemplate(await boot(2), 'Order');
await exercise('l2-take-105', orders.find((o) => o.payload.label === 'SELL-105'), 'Take', {});
const v2c = await verify(2);
expect(!v2c.verified, `control (SELL-105) rejected → ${v2c.proof?.payload?.proof}`);
orders = ofTemplate(await boot(2), 'Order');
await exercise('l2-take-80', orders.find((o) => o.payload.label === 'SELL-80'), 'Take', {});
const v2 = await verify(2);
expect(v2.verified, `exploit (SELL-80) solved → ${v2.flag?.payload?.value ?? v2.message}`);

step('LEVEL 3 — Prize Vault');
let l3 = await boot(3);
const vault = ofTemplate(l3, 'PrizeVault')[0];
const holding = ofTemplate(l3, 'Holding')[0];
await exercise('l3-buy-honest', vault, 'Buy', { holdingCid: holding.contractId });
const v3c = await verify(3);
expect(!v3c.verified, `control (100.0 holding) rejected → ${v3c.proof?.payload?.proof}`);
await exercise('l3-split', holding, 'Split', { splitAmount: '250.0' });
l3 = await boot(3);
console.log('  holdings after split:', ofTemplate(l3, 'Holding').map((h) => h.payload.amount).join(', '));
const big = ofTemplate(l3, 'Holding').find((h) => Number(h.payload.amount) >= 250);
await exercise('l3-buy', vault, 'Buy', { holdingCid: big.contractId });
const v3 = await verify(3);
expect(v3.verified, `exploit (250.0 holding) solved → ${v3.flag?.payload?.value ?? v3.message}`);

step('LEVEL 4 — The Relayer');
const gateway = ofTemplate(await boot(4), 'Gateway')[0];
const message = (callback: unknown) => ({ message: { source: 'ethereum', payload: 'transfer 10 to bob', callback } });
await exercise('l4-receipt', gateway, 'Deliver', message({ tag: 'LogReceipt', value: {} }));
const v4c = await verify(4);
expect(!v4c.verified, `control (LogReceipt) rejected → ${v4c.proof?.payload?.proof}`);
await exercise('l4-mint', gateway, 'Deliver', message({ tag: 'MintCredit', value: '1000.0' }));
const v4 = await verify(4);
expect(v4.verified, `exploit (MintCredit) solved → ${v4.flag?.payload?.value ?? v4.message}`);

if (failures.length > 0) {
  console.log(`\n\x1b[31m✘ ${failures.length} check(s) failed:\n  ${failures.join('\n  ')}\x1b[0m`);
  process.exit(1);
}
console.log('\n\x1b[32m✔ all five flags captured; every control and every locked door held\x1b[0m');
