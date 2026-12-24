// Live Canton wallet client for Damlnaut. Replaces the retired
// local-session-wallet flow entirely: no localStorage, no backend party
// allocation. All player identity + signing comes from a CIP-103 wallet
// discovered via @canton-network/dapp-sdk.
//
// Backend responsibilities are now:
//   - own the damlnaut-issuer party (its own participant)
//   - seed FlagIssuer contracts (per level)
//   - seed Level 1 markets on demand for a player
//   - exercise IssueFlag when /api/levels/N/verify is called
//
// Everything else — Level0Instance create, SubmitLevel0, Level1 Position
// create, Settle — goes browser -> wallet -> wallet's own participant.

import {
  dappSDK as defaultSDK,
  DappSDK,
  RemoteAdapter,
  type ListAccountsResult,
  type Wallet,
} from '@canton-network/dapp-sdk';
import {
  ENT_FLAG,
  ENT_FLAG_PROOF,
  ENT_LEVEL0_INSTANCE,
  ENT_POSITION,
  LEVEL1_POSITION_SIZE,
  MOD_FLAG_ISSUER,
  MOD_LEVEL0,
  MOD_LEVEL1,
  templateId,
  type FlagPayload,
  type FlagProofRecord,
  type Level0InstancePayload,
  type Level0InstanceRecord,
  type PositionPayload,
  type PositionRecord,
} from '../../shared/damlnaut';
import { matchesTemplateIdBrowser } from './templateMatch';

export type WalletSnapshot = {
  party: string;
  hint: string;
  networkId: string;
  namespace: string;
  providerName: string;
};

export type LiveWalletSession = {
  snapshot: WalletSnapshot;
  ledger: DamlnautLiveLedger;
};

let sdkInitPromise: Promise<void> | null = null;

/**
 * Hosted builds set VITE_DAMLNAUT_WALLET_URL to our gateway's dApp API
 * (…/api/v0/dapp). It is the only wallet that can reach this ledger, so skip
 * the SDK's picker and choose it. Unset = the SDK's own picker (local dev).
 */
const WALLET_URL = import.meta.env.VITE_DAMLNAUT_WALLET_URL?.trim();
const hostedWallet = WALLET_URL
  ? new RemoteAdapter({
      name: 'Damlnaut wallet',
      description: 'Signs you in as a guest; no account needed.',
      rpcUrl: WALLET_URL,
    })
  : null;

const dappSDK = hostedWallet
  ? new DappSDK({
      walletPicker: async (entries) => {
        const entry = entries.find((e) => e.providerId === hostedWallet.providerId);
        if (!entry) throw new Error('The Damlnaut wallet is not available.');
        return entry;
      },
    })
  : defaultSDK;

/** Idempotent SDK init. Safe to call from every mount. */
export function initLiveWallet(): Promise<void> {
  if (!sdkInitPromise) {
    sdkInitPromise = dappSDK
      .init(hostedWallet ? { defaultAdapters: [hostedWallet], enableSuggestedWallets: false } : undefined)
      .catch((err) => {
      sdkInitPromise = null;
      throw err;
    });
  }
  return sdkInitPromise;
}

/** Sign in through the wallet window. Returns the primary wallet account. */
export async function connectLiveWallet(issuer: string): Promise<LiveWalletSession> {
  await initLiveWallet();
  const connect = await dappSDK.connect();
  if (!connect.isConnected) {
    throw new Error(
      connect.reason ?? 'Wallet refused to connect. Try again from the wallet extension.',
    );
  }
  const accounts = await dappSDK.listAccounts();
  const primary = pickPrimary(accounts);
  if (!primary) {
    throw new Error('Your wallet has no party yet. Create one in the wallet window (Parties, then New), close that window, and connect again.');
  }
  const status = await dappSDK.status();
  const snapshot: WalletSnapshot = {
    party: primary.partyId,
    hint: primary.hint,
    networkId: primary.networkId,
    namespace: primary.namespace,
    providerName: status.provider.id,
  };
  return {
    snapshot,
    ledger: new DamlnautLiveLedger(snapshot, issuer),
  };
}

export async function disconnectLiveWallet(): Promise<void> {
  try {
    await dappSDK.disconnect();
  } catch {
    // Wallet may already be disconnected; swallow.
  }
}

/**
 * Attempt a silent resume — if the SDK has a persisted session, we get
 * a connected status back without opening the picker.
 */
export async function tryResumeLiveWallet(issuer: string): Promise<LiveWalletSession | null> {
  try {
    await initLiveWallet();
    const state = await dappSDK.isConnected();
    if (!state.isConnected) return null;
    const accounts = await dappSDK.listAccounts();
    const primary = pickPrimary(accounts);
    if (!primary) return null;
    const status = await dappSDK.status();
    const snapshot: WalletSnapshot = {
      party: primary.partyId,
      hint: primary.hint,
      networkId: primary.networkId,
      namespace: primary.namespace,
      providerName: status.provider.id,
    };
    return { snapshot, ledger: new DamlnautLiveLedger(snapshot, issuer) };
  } catch {
    return null;
  }
}

function pickPrimary(accounts: ListAccountsResult): Wallet | null {
  if (!accounts?.length) return null;
  return accounts.find((a) => a.primary) ?? accounts[0];
}

// -----------------------------------------------------------------------------
// Per-level ledger operations
// -----------------------------------------------------------------------------

type CreatedEvent = {
  contractId: string;
  templateId: string;
  createArgument: Record<string, unknown>;
};

type ActiveContractEntry = {
  contractEntry?: {
    JsActiveContract?: {
      createdEvent: CreatedEvent;
    };
  };
};

export class DamlnautLiveLedger {
  constructor(readonly snapshot: WalletSnapshot, readonly issuer: string) {}

  get party(): string {
    return this.snapshot.party;
  }

  // ---- reads ---------------------------------------------------------------

  private async activeContractsForSelf(): Promise<CreatedEvent[]> {
    const endResult = (await dappSDK.ledgerApi({
      requestMethod: 'get',
      resource: '/v2/state/ledger-end',
    })) as { offset: number };
    const offset = endResult.offset ?? 0;
    const query = {
      eventFormat: {
        filtersByParty: {
          [this.party]: {
            cumulative: [
              {
                identifierFilter: {
                  WildcardFilter: { value: { includeCreatedEventBlob: false } },
                },
              },
            ],
          },
        },
        filtersForAnyParty: {
          cumulative: [
            {
              identifierFilter: {
                WildcardFilter: { value: { includeCreatedEventBlob: false } },
              },
            },
          ],
        },
        verbose: false,
      },
      verbose: false,
      activeAtOffset: offset,
    };
    const acs = (await dappSDK.ledgerApi({
      requestMethod: 'post',
      resource: '/v2/state/active-contracts',
      body: query,
    })) as ActiveContractEntry[] | { contracts?: ActiveContractEntry[] };
    const entries = Array.isArray(acs) ? acs : (acs.contracts ?? []);
    return entries
      .map((e) => e.contractEntry?.JsActiveContract?.createdEvent)
      .filter((e): e is CreatedEvent => !!e);
  }

  async findLevel0Instance(): Promise<Level0InstanceRecord | null> {
    const events = await this.activeContractsForSelf();
    const tid = templateId(MOD_LEVEL0, ENT_LEVEL0_INSTANCE);
    const found = events.find(
      (e) =>
        matchesTemplateIdBrowser(e.templateId, tid) &&
        (e.createArgument.player as string) === this.party,
    );
    return found ? toRecord<Level0InstancePayload>(found) : null;
  }

  async findLevel1Position(): Promise<PositionRecord | null> {
    const events = await this.activeContractsForSelf();
    const tid = templateId(MOD_LEVEL1, ENT_POSITION);
    const found = events.find(
      (e) =>
        matchesTemplateIdBrowser(e.templateId, tid) &&
        (e.createArgument.player as string) === this.party,
    );
    return found ? toRecord<PositionPayload>(found) : null;
  }

  /** Flags this player already holds, by level tag. */
  async findFlags(): Promise<Record<string, string>> {
    const tid = templateId(MOD_FLAG_ISSUER, ENT_FLAG);
    const flags: Record<string, string> = {};
    for (const e of await this.activeContractsForSelf()) {
      const flag = e.createArgument as unknown as FlagPayload;
      if (matchesTemplateIdBrowser(e.templateId, tid) && flag.solver === this.party) {
        flags[flag.level] = flag.value;
      }
    }
    return flags;
  }

  // ---- Level 0 -------------------------------------------------------------

  async createLevel0Instance(instanceId: string): Promise<Level0InstanceRecord> {
    const payload: Level0InstancePayload = {
      player: this.party,
      issuer: this.issuer,
      instanceId,
      instructions: 'Exercise SubmitLevel0 to mint a FlagProof visible to the issuer.',
    };
    await dappSDK.prepareExecuteAndWait({
      commandId: `l0-boot-${instanceId}-${nonce()}`,
      actAs: [this.party],
      commands: [
        {
          CreateCommand: {
            templateId: templateId(MOD_LEVEL0, ENT_LEVEL0_INSTANCE),
            createArguments: payload,
          },
        },
      ],
    });
    const created = await this.findLevel0Instance();
    if (!created) {
      throw new Error('Level0Instance was created but is not visible on refresh.');
    }
    return created;
  }

  // ---- Level 1 -------------------------------------------------------------

  async createLevel1Position(marketCid: string, instanceId: string): Promise<PositionRecord> {
    const payload: PositionPayload = {
      player: this.party,
      curator: this.issuer,
      market: marketCid,
      size: LEVEL1_POSITION_SIZE,
      instanceId,
    };
    await dappSDK.prepareExecuteAndWait({
      commandId: `l1-open-${instanceId}-${nonce()}`,
      actAs: [this.party],
      commands: [
        {
          CreateCommand: {
            templateId: templateId(MOD_LEVEL1, ENT_POSITION),
            createArguments: payload as unknown as Record<string, unknown>,
          },
        },
      ],
    });
    const created = await this.findLevel1Position();
    if (!created) {
      throw new Error('Position was created but is not visible on refresh.');
    }
    return created;
  }

  // ---- all levels ----------------------------------------------------------
  // The player signs every choice here, in the wallet. A choice that creates
  // a FlagProof is found by comparing the player's proofs before and after.

  async exercise(
    tag: string,
    level: string,
    target: { templateId: string; contractId: string },
    choice: string,
    choiceArgument: Record<string, unknown>,
  ): Promise<ExerciseOutcome> {
    const proofTid = templateId(MOD_FLAG_ISSUER, ENT_FLAG_PROOF);
    const proofsFor = async () =>
      (await this.activeContractsForSelf()).filter(
        (e) =>
          matchesTemplateIdBrowser(e.templateId, proofTid) &&
          (e.createArgument.solver as string) === this.party &&
          (e.createArgument.level as string) === level,
      );
    const before = new Set((await proofsFor()).map((e) => e.contractId));
    const result = await dappSDK.prepareExecuteAndWait({
      commandId: `${tag}-${nonce()}`,
      actAs: [this.party],
      commands: [
        {
          ExerciseCommand: {
            templateId: target.templateId,
            contractId: target.contractId,
            choice,
            choiceArgument,
          },
        },
      ],
    });
    const updateId = result.tx?.payload?.updateId ?? null;
    const fresh = (await proofsFor()).find((e) => !before.has(e.contractId));
    return {
      updateId,
      proof: fresh ? { ...toRecord<FlagProofRecord['payload']>(fresh), updateId: updateId ?? undefined } : null,
    };
  }
}

export type ExerciseOutcome = {
  updateId: string | null;
  /** The FlagProof this exercise created, if it created one. */
  proof: FlagProofRecord | null;
};

// Canton dedups submissions by (user, actAs, commandId) within a window, so a
// retry with a fixed id is rejected as DUPLICATE_COMMAND even when the first
// attempt succeeded. Each user action gets a fresh id.
function nonce(): string {
  return crypto.randomUUID().slice(0, 8);
}

function toRecord<T>(event: CreatedEvent): { contractId: string; templateId: string; payload: T } {
  return {
    contractId: event.contractId,
    templateId: event.templateId,
    payload: event.createArgument as unknown as T,
  };
}
