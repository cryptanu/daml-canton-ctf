// The hosted stack sleeps when nobody plays. Loading the page wakes it, and
// this hook reports when it is ready. While someone is active it keeps the
// ledger up, so it does not fall asleep between two moves.
import { useEffect, useRef, useState } from 'react';

const POLL_MS = 1500;
const KEEP_ALIVE_MS = 3 * 60_000; // hosting sleeps after 5 quiet minutes
const NAP_MS = 4.5 * 60_000;
const IDLE_MS = 20 * 60_000; // stop keeping it up for an abandoned tab

export type Health = { awake?: boolean; issuer?: string | null };

/**
 * `health` is null until the ledger is ready to play. `naps` counts the times
 * this tab went quiet long enough for the services to have slept: the wallet's
 * event stream does not survive that.
 */
export function useLedgerWake(apiBase: string): { health: Health | null; naps: number } {
  const [health, setHealth] = useState<Health | null>(null);
  const [naps, setNaps] = useState(0);
  const lastInput = useRef(Date.now());
  const lastOk = useRef(0);

  useEffect(() => {
    let stopped = false;
    let running = false;
    let timer: number | undefined;
    const walletUrl = import.meta.env.VITE_DAMLNAUT_WALLET_URL?.trim();

    const tick = async () => {
      if (running) return;
      running = true;
      window.clearTimeout(timer);
      // The wallet gateway sleeps too. Only the wake-up matters, not the reply.
      if (walletUrl) void fetch(walletUrl, { mode: 'no-cors' }).catch(() => undefined);
      let next: Health | null = null;
      try {
        const response = await fetch(`${apiBase}/api/health`, { signal: AbortSignal.timeout(15_000) });
        const body = (await response.json()) as Health;
        if (body.awake && body.issuer) next = body;
      } catch {
        // Still waking: a sleeping service can answer 502 or not at all.
      }
      running = false;
      if (stopped) return;
      if (next) {
        if (lastOk.current && Date.now() - lastOk.current > NAP_MS) setNaps((n) => n + 1);
        lastOk.current = Date.now();
      }
      setHealth(next);
      schedule(next !== null);
    };
    const schedule = (ok: boolean) => {
      if (document.hidden || Date.now() - lastInput.current > IDLE_MS) return;
      timer = window.setTimeout(() => void tick(), ok ? KEEP_ALIVE_MS : POLL_MS);
    };
    const onActivity = () => {
      if (document.hidden) return;
      lastInput.current = Date.now();
      if (Date.now() - lastOk.current > KEEP_ALIVE_MS + 30_000) void tick();
    };

    void tick();
    const events = ['pointerdown', 'keydown', 'visibilitychange'] as const;
    for (const e of events) document.addEventListener(e, onActivity);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      for (const e of events) document.removeEventListener(e, onActivity);
    };
  }, [apiBase]);

  return { health, naps };
}
