// Constants and shapes shared between the browser client and the Damlnaut
// backend. Everything here is safe to bundle into the browser.
//
// Local layout in dev:
//   Canton sandbox JSON Ledger API : http://localhost:7575  (canton sandbox --json-api-port 7575)
//   Damlnaut backend / verifier    : http://localhost:8787
//   Vite frontend                  : http://localhost:5173

export const DAML_JSON_API_URL_DEFAULT = 'http://localhost:7575';
export const DAMLNAUT_PACKAGE_NAME = 'daml-canton-ctf';
export const DAMLNAUT_ISSUER_HINT = 'damlnaut-issuer';
export const DAMLNAUT_PLAYER_HINT_PREFIX = 'damlnaut-player';
export const DAMLNAUT_NETWORK_ID = 'canton-localnet';
export const DAMLNAUT_PROVIDER_NAME = 'Canton Localnet (Daml SDK)';

// Module + entity names — matched against the Daml sources under daml/Damlnaut/.
export const MOD_LEVEL0 = 'Damlnaut.Level0';
export const MOD_LEVEL1 = 'Damlnaut.Level1';
export const MOD_FLAG_ISSUER = 'Damlnaut.FlagIssuer';
export const ENT_LEVEL0_INSTANCE = 'Level0Instance';
export const ENT_MARKET = 'Market';
export const ENT_POSITION = 'Position';
export const ENT_FLAG_ISSUER = 'FlagIssuer';
export const ENT_FLAG_PROOF = 'FlagProof';
export const ENT_FLAG = 'Flag';

export const CHOICE_SUBMIT_LEVEL0 = 'SubmitLevel0';
export const CHOICE_OPEN = 'Open';
export const CHOICE_SETTLE = 'Settle';
export const CHOICE_ISSUE_FLAG = 'IssueFlag';

// -------- Level 0: bare proof --------
export const LEVEL0_LEVEL_TAG = 'level-0';
export const LEVEL0_EXPECTED_PROOF = 'level-0-submitted';
export const LEVEL0_FLAG_VALUE = 'flag{daml_localnet_lvl0_ok}';

// -------- Level 1: Settlement Day --------
export const LEVEL1_LEVEL_TAG = 'level-1';
export const LEVEL1_EXPECTED_PROOF = 'profit:99.0';
export const LEVEL1_FLAG_VALUE = 'flag{market_rebound}';
export const LEVEL1_MARKET_ALPHA_SYMBOL = 'ALPHA';
export const LEVEL1_MARKET_ALPHA_PRICE = '1.0';
export const LEVEL1_MARKET_BETA_SYMBOL = 'BETA';
export const LEVEL1_MARKET_BETA_PRICE = '100.0';
export const LEVEL1_MARKET_CONFIGS = [
  { symbol: LEVEL1_MARKET_ALPHA_SYMBOL, price: LEVEL1_MARKET_ALPHA_PRICE },
  { symbol: LEVEL1_MARKET_BETA_SYMBOL, price: LEVEL1_MARKET_BETA_PRICE },
  { symbol: 'GAMMA', price: '12.5' },
] as const;
export const LEVEL1_OPEN_MARKET_SYMBOL = LEVEL1_MARKET_ALPHA_SYMBOL;
export const LEVEL1_POSITION_SIZE = '1.0';

// -------- Level 2: Order Book --------
export const MOD_LEVEL2 = 'Damlnaut.Level2';
export const ENT_ORDER = 'Order';
export const CHOICE_TAKE = 'Take';
export const LEVEL2_LEVEL_TAG = 'level-2';
export const LEVEL2_EXPECTED_PROOF = 'filled@80.0';
export const LEVEL2_FLAG_VALUE = 'flag{stale_order_filled}';
/** Orders the curator seeds. `expiresInMinutes` counts from the time of seeding. */
export const LEVEL2_ORDER_CONFIGS = [
  { label: 'SELL-105', price: '105.0', expiresInMinutes: 7 * 24 * 60 },
  { label: 'SELL-110', price: '110.0', expiresInMinutes: 3 * 24 * 60 },
  { label: 'SELL-80', price: '80.0', expiresInMinutes: -60 },
] as const;

// -------- Level 3: Prize Vault --------
export const MOD_LEVEL3 = 'Damlnaut.Level3';
export const ENT_HOLDING = 'Holding';
export const ENT_PRIZE_VAULT = 'PrizeVault';
export const CHOICE_SPLIT = 'Split';
export const CHOICE_BUY = 'Buy';
export const LEVEL3_LEVEL_TAG = 'level-3';
export const LEVEL3_EXPECTED_PROOF = 'vault-bought';
export const LEVEL3_FLAG_VALUE = 'flag{negative_remainder}';
export const LEVEL3_ISSUED_AMOUNT = '100.0';
export const LEVEL3_VAULT_PRICE = '250.0';

// -------- Level 4: The Relayer --------
export const MOD_LEVEL4 = 'Damlnaut.Level4';
export const ENT_GATEWAY = 'Gateway';
export const ENT_CREDIT = 'Credit';
export const ENT_RECEIPT = 'Receipt';
export const CHOICE_DELIVER = 'Deliver';
export const LEVEL4_LEVEL_TAG = 'level-4';
export const LEVEL4_EXPECTED_PROOF = 'credit-minted';
export const LEVEL4_FLAG_VALUE = 'flag{forged_callback}';
/** The message the panel starts with (JSON Ledger API v2 encoding of the Daml Message record). */
export const LEVEL4_DEFAULT_MESSAGE = {
  source: 'ethereum',
  payload: 'transfer 10 to bob',
  callback: { tag: 'LogReceipt', value: {} },
} as const;

// Canonical list of levels whose FlagIssuer contract the backend seeds
// on boot. Adding a level is: append here, add a Level<N>.daml file,
// add /api/levels/N/* endpoints.
export type LevelIssuerConfig = {
  level: string;
  expectedProof: string;
  flagValue: string;
};

export const LEVEL_ISSUER_CONFIGS: readonly LevelIssuerConfig[] = [
  { level: LEVEL0_LEVEL_TAG, expectedProof: LEVEL0_EXPECTED_PROOF, flagValue: LEVEL0_FLAG_VALUE },
  { level: LEVEL1_LEVEL_TAG, expectedProof: LEVEL1_EXPECTED_PROOF, flagValue: LEVEL1_FLAG_VALUE },
  { level: LEVEL2_LEVEL_TAG, expectedProof: LEVEL2_EXPECTED_PROOF, flagValue: LEVEL2_FLAG_VALUE },
  { level: LEVEL3_LEVEL_TAG, expectedProof: LEVEL3_EXPECTED_PROOF, flagValue: LEVEL3_FLAG_VALUE },
  { level: LEVEL4_LEVEL_TAG, expectedProof: LEVEL4_EXPECTED_PROOF, flagValue: LEVEL4_FLAG_VALUE },
];

// Template-id builder. Daml 3.4's JSON Ledger API accepts package-name
// references of the form `#<packageName>:<Module>:<Entity>`.
export function templateId(module: string, entity: string): string {
  return `#${DAMLNAUT_PACKAGE_NAME}:${module}:${entity}`;
}

/**
 * The same template by package name instead of package id. A contract carries
 * the id of the version that created it, and a command sent to that id runs
 * that version's code. By name, Canton runs the newest version.
 */
export function byPackageName(id: string): string {
  return `#${DAMLNAUT_PACKAGE_NAME}:${id.split(':').slice(-2).join(':')}`;
}

// -------- Ledger record shapes (subset used by the app) --------

export type Level0InstancePayload = {
  player: string;
  issuer: string;
  instanceId: string;
  instructions: string;
};

export type FlagIssuerPayload = {
  issuer: string;
  level: string;
  expectedProof: string;
  flagValue: string;
};

export type FlagProofPayload = {
  solver: string;
  issuer: string;
  level: string;
  instanceId: string;
  proof: string;
};

export type FlagPayload = {
  issuer: string;
  solver: string;
  level: string;
  instanceId: string;
  value: string;
};

export type MarketPayload = {
  curator: string;
  player: string;
  symbol: string;
  price: string; // Daml Decimal is JSON-encoded as string
};

export type PositionPayload = {
  player: string;
  curator: string;
  market: string; // ContractId of Market
  size: string;
  instanceId: string;
};

export type Level0InstanceRecord = {
  contractId: string;
  templateId: string;
  payload: Level0InstancePayload;
};

export type MarketRecord = {
  contractId: string;
  templateId: string;
  payload: MarketPayload;
};

export type PositionRecord = {
  contractId: string;
  templateId: string;
  payload: PositionPayload;
};

export type FlagProofRecord = {
  contractId: string;
  templateId: string;
  payload: FlagProofPayload;
  updateId?: string;
};

export type FlagRecord = {
  contractId: string;
  templateId: string;
  payload: FlagPayload;
};

// -------- Contracts the UI lists, and the backend API shapes --------


/** Any active contract the UI lists for a level (orders, holdings, vault, gateway). */
export type LedgerRecord<T = Record<string, unknown>> = {
  contractId: string;
  templateId: string;
  payload: T;
};

export type OrderPayload = {
  curator: string;
  player: string;
  label: string;
  price: string;
  expiresAt: string; // Daml Time, ISO-8601
  instanceId: string;
};

export type HoldingPayload = {
  issuer: string;
  owner: string;
  amount: string;
  instanceId: string;
};

export type PrizeVaultPayload = {
  curator: string;
  player: string;
  price: string;
  instanceId: string;
};

export type GatewayPayload = {
  curator: string;
  relayer: string;
  instanceId: string;
};

/**
 * Every level has the same two calls. Both act for the signed-in guest named by
 * the request's bearer token, so they take no arguments.
 */
export type BootstrapLevelResponse = {
  contracts: LedgerRecord[];
};
export type VerifyLevelResponse = {
  proof: FlagProofRecord | null;
  flag: FlagRecord | null;
  verified: boolean;
  message: string;
};
