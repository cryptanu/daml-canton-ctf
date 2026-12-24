// Minimal typed client for the Daml SDK JSON Ledger API v2 (Daml 3.4+).
// Endpoints referenced:
//   POST /v2/parties                       - allocate a party
//   POST /v2/commands/submit-and-wait      - submit a command batch, returns updateId
//   POST /v2/state/active-contracts        - active-contract-set query
//   GET  /v2/state/ledger-end              - current absolute offset
//
// Canton checks a bearer token on every call when its ledger API has an auth
// service configured (deploy/railway/canton/entrypoint.sh). Pass `token` as a
// function to send a fresh one each time.

export type LedgerCommand =
  | {
      CreateCommand: {
        templateId: string;
        createArguments: Record<string, unknown>;
      };
    }
  | {
      ExerciseCommand: {
        templateId: string;
        contractId: string;
        choice: string;
        choiceArgument: Record<string, unknown>;
      };
    }
  | {
      CreateAndExerciseCommand: {
        templateId: string;
        createArguments: Record<string, unknown>;
        choice: string;
        choiceArgument: Record<string, unknown>;
      };
    };

export type SubmitAndWaitRequest = {
  commands: LedgerCommand[];
  userId: string;
  commandId: string;
  actAs: string[];
  readAs?: string[];
};

export type SubmitAndWaitResponse = {
  updateId: string;
  completionOffset: number;
};

export type AllocatePartyRequest = {
  partyIdHint?: string;
  identityProviderId?: string;
  synchronizerId?: string;
};

export type AllocatePartyResponse = {
  partyDetails: {
    party: string;
    isLocal: boolean;
    localMetadata: {
      resourceVersion: string;
      annotations: Record<string, string>;
    };
    identityProviderId: string;
  };
};

export type CreatedEvent = {
  offset: number;
  nodeId: number;
  contractId: string;
  templateId: string;
  /** Name of the package the contract's template belongs to. */
  packageName?: string;
  contractKey: unknown;
  createArgument: Record<string, unknown>;
  createdEventBlob?: string;
  witnessParties?: string[];
  signatories?: string[];
  observers?: string[];
};

export type ActiveContractEntry = {
  contractEntry?: {
    JsActiveContract?: {
      createdEvent: CreatedEvent;
      synchronizerId?: string;
      reassignmentCounter?: string;
    };
  };
};

export type LedgerEndResponse = { offset: number };

export type ConnectedSynchronizer = {
  synchronizerAlias: string;
  synchronizerId: string;
  permission: string;
};

export type ConnectedSynchronizersResponse = {
  connectedSynchronizers: ConnectedSynchronizer[];
};

export type WildcardActiveContractsRequest = {
  eventFormat: {
    filtersByParty: Record<string, unknown>;
    // Asking for any party needs a right only operators have, so name the party.
    filtersForAnyParty?: {
      cumulative: Array<{
        identifierFilter: {
          WildcardFilter: {
            value: { includeCreatedEventBlob: boolean };
          };
        };
      }>;
    };
    verbose: boolean;
  };
  verbose: boolean;
  activeAtOffset: number;
};

export type FetchImpl = (url: string, init?: RequestInit) => Promise<Response>;

const globalFetch: FetchImpl | undefined =
  typeof fetch !== 'undefined' ? (fetch.bind(globalThis) as FetchImpl) : undefined;

export type JsonApiClientOptions = {
  baseUrl: string;
  fetchImpl?: FetchImpl;
  token?: string | (() => string);
};

export class JsonApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchImpl;
  private readonly token?: string | (() => string);

  constructor(opts: JsonApiClientOptions) {
    if (!globalFetch && !opts.fetchImpl) {
      throw new Error('JsonApiClient requires a fetch implementation.');
    }
    this.baseUrl = opts.baseUrl.replace(/\/$/, '');
    this.fetchImpl = opts.fetchImpl ?? (globalFetch as FetchImpl);
    this.token = opts.token;
  }

  async allocateParty(req: AllocatePartyRequest = {}): Promise<AllocatePartyResponse> {
    return this.postJson<AllocatePartyResponse>('/v2/parties', {
      partyIdHint: req.partyIdHint ?? '',
      identityProviderId: req.identityProviderId ?? '',
      synchronizerId: req.synchronizerId ?? '',
    });
  }

  async listParties(): Promise<Array<{ party: string; isLocal: boolean }>> {
    type Page = { partyDetails?: Array<{ party: string; isLocal: boolean }>; nextPageToken?: string };
    const all: Array<{ party: string; isLocal: boolean }> = [];
    let pageToken = '';
    // Canton answers a page at a time (10000 parties by default).
    for (let page = 0; page < 100; page++) {
      const raw = await this.getJson<Page | Page['partyDetails']>(
        `/v2/parties${pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : ''}`,
      );
      if (Array.isArray(raw)) return raw;
      all.push(...(raw?.partyDetails ?? []));
      pageToken = raw?.nextPageToken ?? '';
      if (!pageToken) break;
    }
    return all;
  }

  async submitAndWait(req: SubmitAndWaitRequest): Promise<SubmitAndWaitResponse> {
    return this.postJson<SubmitAndWaitResponse>('/v2/commands/submit-and-wait', req);
  }

  /** Upload a DAR (raw bytes) to the participant. Idempotent on Canton. */
  async uploadDar(dar: Uint8Array): Promise<void> {
    const headers = this.headers();
    headers['Content-Type'] = 'application/octet-stream';
    const res = await this.fetchImpl(`${this.baseUrl}/v2/packages`, {
      method: 'POST',
      headers,
      body: dar as unknown as BodyInit,
    });
    await this.readJson<unknown>(res, '/v2/packages');
  }

  /** Create a participant user; a 409 (already exists) is treated as success. */
  async ensureUser(id: string): Promise<void> {
    try {
      await this.postJson<unknown>('/v2/users', {
        user: { id, primaryParty: '', isDeactivated: false, identityProviderId: '' },
        rights: [],
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/-> (409|400)|ALREADY_EXISTS/.test(message)) throw error;
    }
  }

  /** Parties a participant user may act as. */
  async userActAsParties(userId: string): Promise<string[]> {
    const raw = await this.getJson<{ rights?: Array<{ kind?: { CanActAs?: { value?: { party?: string } } } }> }>(
      `/v2/users/${encodeURIComponent(userId)}/rights`,
    );
    return (raw.rights ?? [])
      .map((right) => right.kind?.CanActAs?.value?.party)
      .filter((party): party is string => typeof party === 'string');
  }

  /** Grant a participant user act-as and read-as rights on a party. */
  async grantActAs(userId: string, party: string): Promise<void> {
    await this.postJson<unknown>(`/v2/users/${encodeURIComponent(userId)}/rights`, {
      userId,
      identityProviderId: '',
      rights: [
        { kind: { CanActAs: { value: { party } } } },
        { kind: { CanReadAs: { value: { party } } } },
      ],
    });
  }

  /** Let an operator user read what any party on this participant can see. */
  async grantReadAsAnyParty(userId: string): Promise<void> {
    await this.postJson<unknown>(`/v2/users/${encodeURIComponent(userId)}/rights`, {
      userId,
      identityProviderId: '',
      rights: [{ kind: { CanReadAsAnyParty: { value: {} } } }],
    });
  }

  async listPackageIds(): Promise<string[]> {
    const raw = await this.getJson<{ packageIds?: string[] }>('/v2/packages');
    return raw.packageIds ?? [];
  }

  async getPackageStatus(packageId: string): Promise<string> {
    const raw = await this.getJson<{ packageStatus?: string }>(`/v2/package-status/${packageId}`);
    return raw.packageStatus ?? 'UNKNOWN';
  }

  async ledgerEnd(): Promise<LedgerEndResponse> {
    return this.getJson<LedgerEndResponse>('/v2/state/ledger-end');
  }

  async connectedSynchronizers(): Promise<ConnectedSynchronizersResponse> {
    return this.getJson<ConnectedSynchronizersResponse>('/v2/state/connected-synchronizers');
  }

  async activeContracts(req: WildcardActiveContractsRequest): Promise<ActiveContractEntry[]> {
    const raw = await this.postJson<unknown>('/v2/state/active-contracts', req);
    return normalizeContracts(raw);
  }

  /**
   * Active contracts a party can see, optionally only of the given templates.
   * Canton answers at most 200 contracts per call, so always ask for a set
   * that stays small: one player's contracts, or one template's.
   */
  async activeContractsFor(
    party: string,
    options?: { atOffset?: number; templates?: string[] },
  ): Promise<CreatedEvent[]> {
    const offset = options?.atOffset ?? (await this.ledgerEnd()).offset;
    const cumulative = options?.templates?.length
      ? options.templates.map((templateId) => ({
          identifierFilter: { TemplateFilter: { value: { templateId, includeCreatedEventBlob: false } } },
        }))
      : [{ identifierFilter: { WildcardFilter: { value: { includeCreatedEventBlob: false } } } }];
    const entries = await this.activeContracts({
      eventFormat: { filtersByParty: { [party]: { cumulative } }, verbose: false },
      verbose: false,
      activeAtOffset: offset,
    });
    return entries
      .map((e) => e.contractEntry?.JsActiveContract?.createdEvent)
      .filter((e): e is CreatedEvent => !!e);
  }

  private async postJson<T>(path: string, body: unknown): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    return this.readJson<T>(res, path);
  }

  private async getJson<T>(path: string): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: 'GET',
      headers: this.headers(),
    });
    return this.readJson<T>(res, path);
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = typeof this.token === 'function' ? this.token() : this.token;
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  }

  private async readJson<T>(res: Response, path: string): Promise<T> {
    const text = await res.text();
    if (!res.ok) {
      const message = truncate(text || res.statusText, 500);
      throw new Error(`JSON Ledger API ${path} -> ${res.status}: ${message}`);
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error(`JSON Ledger API ${path} returned non-JSON body: ${truncate(text, 200)}`);
    }
  }
}

// The active-contracts endpoint returns either a flat array or an object with
// a `contracts` field depending on Canton sub-version. Handle both.
function normalizeContracts(raw: unknown): ActiveContractEntry[] {
  if (Array.isArray(raw)) return raw as ActiveContractEntry[];
  if (raw && typeof raw === 'object') {
    const obj = raw as { contracts?: ActiveContractEntry[]; contractEntries?: ActiveContractEntry[] };
    if (obj.contracts) return obj.contracts;
    if (obj.contractEntries) return obj.contractEntries;
  }
  return [];
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : `${s.slice(0, n)}...`;
}
