// Local dev entrypoint. Vercel uses api/index.ts instead.
import { createApp, jsonApiUrl, ledger } from './app.js';

const port = Number(process.env.PORT ?? 8787);
const app = createApp();

// Boot the issuer in the background, retrying until Canton and its
// synchronizer are ready (containers race on startup).
async function bootWithRetry() {
  for (let attempt = 1; ; attempt++) {
    try {
      await ledger.waitUntilAwake();
      await ledger.ensureReady();
      console.log('[damlnaut] issuer ready');
      return;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[damlnaut] issuer boot attempt ${attempt} failed: ${message.slice(0, 160)}`);
      await new Promise((r) => setTimeout(r, Math.min(5000 * attempt, 30000)));
    }
  }
}
void bootWithRetry();

// The host puts a service to sleep after a few minutes without traffic, and
// waking takes a while. Once something has woken this backend, keep the ledger
// and the wallet gateway up for a stretch, so a visitor who steps away, or the
// next visitor, does not wait again. An open game page extends it by itself.
const stayAwakeMs = Number(process.env.STAY_AWAKE_MINUTES ?? 120) * 60_000;
const gateway = (process.env.GUEST_OIDC_REDIRECT_ORIGINS ?? '').split(',')[0]?.trim();
const startedAt = Date.now();
const keepAwake = () => {
  if (Date.now() - startedAt > stayAwakeMs) return clearInterval(keepAwakeTimer);
  void ledger.isAwake();
  if (gateway) void fetch(`${gateway}/login/`, { signal: AbortSignal.timeout(20_000) }).catch(() => undefined);
};
const keepAwakeTimer = setInterval(keepAwake, 3 * 60_000);
keepAwake(); // also wakes both right away, in parallel with our own start

app.listen(port, () => {
  console.log(`damlnaut backend listening on http://localhost:${port}`);
  console.log(`  json ledger api : ${jsonApiUrl}`);
});
