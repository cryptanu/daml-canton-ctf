// Player session, per-case ledger state and the one path every move takes:
// sign in if needed, load the case's contracts, sign the choice in the wallet,
// then ask the verifier.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LEVEL1_OPEN_MARKET_SYMBOL,
  type BootstrapLevelResponse,
  type LedgerRecord,
  type CaseReport,
  type VerifyLevelResponse,
} from '../shared/damlnaut';
import { getApiBase, postJson, SignedOutError } from './api';
import type { Case } from './cases';
import { useLedgerWake } from './canton/ledgerWake';
import {
  connectLiveWallet,
  disconnectLiveWallet,
  initLiveWallet,
  tryResumeLiveWallet,
  type DamlnautLiveLedger,
  type ExerciseOutcome,
  type LiveWalletSession,
} from './canton/liveWallet';
import { openWalletWindow } from './canton/walletWindow';

export type Attempt = {
  label: string;
  /** done = a step that creates no proof, such as a split. */
  result: 'accepted' | 'rejected' | 'done' | 'failed';
  detail: string;
};

export type CaseState = {
  phase: 'idle' | 'loading' | 'signing' | 'verifying' | 'ready';
  contracts: LedgerRecord[];
  loaded: boolean;
  attempts: Attempt[];
  flag: string | null;
  /** Arrives from the backend once the flag is held; never bundled with the page. */
  report: CaseReport | null;
  error: string | null;
};

export type Move = {
  label: string;
  /** Runs once signed in, with the case's current contracts. */
  run: (ledger: DamlnautLiveLedger, contracts: LedgerRecord[]) => Promise<ExerciseOutcome>;
};

export type Account = 'waking' | 'restoring' | 'signed-out' | 'signing-in' | 'signed-in';

const EMPTY: CaseState = { phase: 'idle', contracts: [], loaded: false, attempts: [], flag: null, report: null, error: null };

// Attempts are not on the ledger, so remember them per player in this browser.
// The key changes when labels or proof texts do, so that a returning player
// does not see entries that no longer match the contracts.
const attemptsKey = (party: string) => `damlnaut-attempts-v2:${party}`;
const formerAttemptsKey = (party: string) => `damlnaut-attempts:${party}`;
function readAttempts(party: string): Record<string, Attempt[]> {
  try {
    return JSON.parse(localStorage.getItem(attemptsKey(party)) ?? '{}') as Record<string, Attempt[]>;
  } catch {
    return {};
  }
}

export function useGame() {
  const { health, naps } = useLedgerWake(getApiBase());
  const issuer = health?.issuer ?? null;
  const [session, setSession] = useState<LiveWalletSession | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [resumed, setResumed] = useState(false);
  const [states, setStates] = useState<Record<string, CaseState>>({});
  const [accountError, setAccountError] = useState<string | null>(null);
  const busy = useRef(false);

  const patch = useCallback((tag: string, change: (s: CaseState) => Partial<CaseState>) => {
    setStates((all) => {
      const current = all[tag] ?? EMPTY;
      return { ...all, [tag]: { ...current, ...change(current) } };
    });
  }, []);

  /** Take over a signed-in session: show the flags and attempts it already has. */
  const adopt = useCallback(async (next: LiveWalletSession) => {
    const flags = await next.ledger.findFlags();
    localStorage.removeItem(formerAttemptsKey(next.ledger.party));
    const attempts = readAttempts(next.ledger.party);
    const tags = new Set([...Object.keys(flags), ...Object.keys(attempts)]);
    setStates(
      Object.fromEntries([...tags].map((tag) => [tag, { ...EMPTY, flag: flags[tag] ?? null, attempts: attempts[tag] ?? [] }])),
    );
    setSession(next);
    return flags;
  }, []);

  // Pick up a session from an earlier visit once the ledger is awake.
  const resumeStarted = useRef(false);
  useEffect(() => {
    if (!issuer || resumeStarted.current) return;
    resumeStarted.current = true;
    void (async () => {
      try {
        await initLiveWallet();
        const existing = await tryResumeLiveWallet(issuer);
        if (existing) await adopt(existing);
      } catch (error) {
        console.warn('[damlnaut] could not restore the wallet session', error);
      } finally {
        setResumed(true);
      }
    })();
  }, [issuer, adopt]);

  // The wallet's event stream is gone after a nap, and approvals would hang.
  useEffect(() => {
    if (naps > 0 && session && !busy.current) window.location.reload();
  }, [naps, session]);

  useEffect(() => {
    if (!session) return;
    const attempts = Object.fromEntries(
      Object.entries(states)
        .filter(([, s]) => s.attempts.length > 0)
        .map(([tag, s]) => [tag, s.attempts]),
    );
    localStorage.setItem(attemptsKey(session.ledger.party), JSON.stringify(attempts));
  }, [states, session]);

  const account: Account = session
    ? 'signed-in'
    : signingIn
      ? 'signing-in'
      : !issuer
        ? 'waking'
        : resumed
          ? 'signed-out'
          : 'restoring';

  const connect = async (win: ReturnType<typeof openWalletWindow>) => {
    if (!issuer) throw new Error('The ledger is still waking up. Try again in a moment.');
    setSigningIn(true);
    setAccountError(null);
    try {
      const next = await win.guard(connectLiveWallet(issuer), 1500, 'The sign-in window was closed. Try again.');
      return { session: next, flags: await adopt(next) };
    } catch (error) {
      void disconnectLiveWallet();
      throw error;
    } finally {
      setSigningIn(false);
    }
  };

  const signIn = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const win = openWalletWindow();
      await connect(win);
      win.close();
    } catch (error) {
      setAccountError(errorMessage(error));
    } finally {
      busy.current = false;
    }
  };

  const signOut = async () => {
    await disconnectLiveWallet();
    setSession(null);
    setStates({});
  };

  /** The backend refused our sign-in: forget it, so the next move signs in afresh. */
  const expire = (error: unknown) => {
    if (!(error instanceof SignedOutError)) return;
    void disconnectLiveWallet();
    setSession(null);
  };

  const load = useCallback(
    async (c: Case, ledger: DamlnautLiveLedger) => {
      const contracts = await loadContracts(c, ledger);
      patch(c.tag, () => ({ contracts, loaded: true }));
      return contracts;
    },
    [patch],
  );

  /** Show the case's live contracts when a signed-in player opens it. */
  const open = useCallback(
    async (c: Case) => {
      if (!session || busy.current) return;
      patch(c.tag, () => ({ phase: 'loading', error: null }));
      try {
        await load(c, session.ledger);
      } catch (error) {
        expire(error);
        patch(c.tag, () => ({ error: errorMessage(error) }));
      } finally {
        // A move may have started while this was loading.
        patch(c.tag, (s) => ({ phase: s.phase === 'loading' ? 'ready' : s.phase }));
      }
    },
    [session, load, patch],
  );

  /** Make a move. Must be called directly from a click, for the wallet window. */
  const play = async (c: Case, move: Move): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    const record = (attempt: Omit<Attempt, 'label'>) =>
      patch(c.tag, (s) => ({ attempts: [...s.attempts, { label: move.label, ...attempt }] }));
    try {
      const win = openWalletWindow();
      let ledger = session?.ledger;
      try {
        if (!ledger) {
          const joined = await connect(win);
          ledger = joined.session.ledger;
          if (joined.flags[c.tag]) {
            win.close(); // Already solved on an earlier visit.
            return true;
          }
        }
        patch(c.tag, () => ({ phase: 'signing', error: null }));
        const contracts = await load(c, ledger);
        const outcome = await win.guard(
          move.run(ledger, contracts),
          20_000,
          'The wallet window was closed before the transaction went through.',
        );
        if (!outcome.proof) {
          record({ result: 'done', detail: 'Transaction signed' });
          await load(c, ledger);
          return false;
        }
        patch(c.tag, () => ({ phase: 'verifying' }));
        const verify = await postJson<VerifyLevelResponse>(`/api/levels/${c.num}/verify`, ledger.snapshot.accessToken);
        const detail = outcome.proof.payload.proof;
        if (verify.verified) {
          record({ result: 'accepted', detail });
          patch(c.tag, () => ({ flag: verify.flag?.payload.value ?? null, report: verify.report }));
          return true;
        }
        record({ result: 'rejected', detail });
        await load(c, ledger);
        return false;
      } catch (error) {
        win.close();
        if (ledger) await load(c, ledger).catch(() => undefined);
        throw error;
      }
    } catch (error) {
      expire(error);
      patch(c.tag, () => ({ error: errorMessage(error) }));
      return false;
    } finally {
      busy.current = false;
      patch(c.tag, () => ({ phase: 'ready' }));
    }
  };

  /** Fetch the report for a case solved on an earlier visit. */
  const loadReport = async (c: Case) => {
    if (!session) return;
    try {
      const path = `/api/levels/${c.num}/verify`;
      const verify = await postJson<VerifyLevelResponse>(path, session.ledger.snapshot.accessToken);
      if (verify.report) patch(c.tag, () => ({ report: verify.report }));
      else patch(c.tag, () => ({ error: 'The report for this case could not be loaded.' }));
    } catch (error) {
      expire(error);
      patch(c.tag, () => ({ error: errorMessage(error) }));
    }
  };

  return {
    account,
    accountError,
    player: session?.snapshot.hint ?? null,
    party: session?.ledger.party ?? null,
    stateOf: (c: Case): CaseState => states[c.tag] ?? EMPTY,
    signIn,
    signOut,
    open,
    play,
    loadReport,
  };
}

export type Game = ReturnType<typeof useGame>;

/** The curator's contracts for this case, seeded on first use. */
async function loadContracts(c: Case, ledger: DamlnautLiveLedger): Promise<LedgerRecord[]> {
  const path = `/api/levels/${c.num}/bootstrap`;
  return (await postJson<BootstrapLevelResponse>(path, ledger.snapshot.accessToken)).contracts;
}

export const HOME_MARKET = LEVEL1_OPEN_MARKET_SYMBOL;

export function errorMessage(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error ?? 'Unknown error');
  if (/Transaction with commandId .* failed to execute/.test(message)) {
    return 'The transaction did not go through: you rejected it in the wallet, or the ledger refused it.';
  }
  if (message.includes('CONTRACT_NOT_FOUND')) {
    return 'That contract was already used. The list has been refreshed; try again.';
  }
  return message;
}
