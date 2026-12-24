// Render config.template.json from env, then exec the Wallet Gateway.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';

const need = ['GATEWAY_CLIENT_SECRET', 'LEDGER_API_URL', 'GUEST_OIDC_ISSUER'];
for (const k of need) if (!process.env[k]) { console.error(`missing env ${k}`); process.exit(1); }
const env = {
  GATEWAY_LEDGER_USER: 'damlnaut-user',
  GATEWAY_ALLOWED_ORIGINS: '*',
  GATEWAY_PORT: process.env.PORT ?? '3030', // Railway injects PORT
  // Empty = no gateway admin. Set to a user id only you can sign in as.
  GATEWAY_ADMIN_USER: '',
  GUEST_OIDC_CLIENT_ID: 'damlnaut-web',
  GUEST_OIDC_AUDIENCE: 'damlnaut',
  ...process.env,
};
env.GUEST_OIDC_ISSUER = env.GUEST_OIDC_ISSUER.replace(/\/$/, '');
const out = readFileSync('config.template.json', 'utf8').replace(/\$\{(\w+)\}/g, (_, k) => env[k] ?? '');
const config = JSON.parse(out);
writeFileSync('config.json', out);

// The gateway reads `bootstrap` (identity providers, networks) only when its
// store is empty, so a changed bootstrap would be ignored on a persistent
// volume. When the bootstrap differs from the one the store was built from,
// drop the store so it is rebuilt. Wallet records go with it; the parties
// stay on Canton.
mkdirSync('data', { recursive: true });
const hashFile = 'data/bootstrap.sha256';
const hash = createHash('sha256').update(JSON.stringify(config.bootstrap)).digest('hex');
const previous = existsSync(hashFile) ? readFileSync(hashFile, 'utf8').trim() : null;
if (previous !== hash) {
  if (existsSync('data/store.sqlite')) {
    console.log(`bootstrap config changed (${previous ?? 'no record'} -> ${hash}); resetting gateway store`);
    for (const f of ['store.sqlite', 'store.sqlite-wal', 'store.sqlite-shm']) rmSync(`data/${f}`, { force: true });
  }
  writeFileSync(hashFile, `${hash}\n`);
}

// One-click sign-in: add auto-login.js to the login page. The gateway has no
// setting for this, so if a new version moves the page, players just see the
// normal login form.
try {
  const web = 'node_modules/@canton-network/wallet-gateway-remote/dist/web/frontend';
  const page = `${web}/login/index.html`;
  const html = readFileSync(page, 'utf8');
  copyFileSync('auto-login.js', `${web}/assets/damlnaut-auto-login.js`);
  if (!html.includes('damlnaut-auto-login')) {
    writeFileSync(page, html.replace('</body>', '<script src="../assets/damlnaut-auto-login.js"></script></body>'));
  }
} catch (error) {
  console.warn(`auto sign-in not installed: ${error.message}`);
}

const child = spawn('npx', ['wallet-gateway', '-c', 'config.json'], { stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 1));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => child.kill(sig));
