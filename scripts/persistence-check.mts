// Does the ledger keep its state across a restart?
//   npx tsx scripts/persistence-check.mts          play, and record what exists
//   (restart the stack)
//   npx tsx scripts/persistence-check.mts verify   check it is all still there
// Runs as the backend does, so it needs the backend's environment
// (DAML_JSON_API_URL, and GUEST_OIDC_PRIVATE_KEY when the ledger checks tokens).
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { LEDGER_USER, LedgerContext } from '../server/ledgerContext.ts';
import { byPackageName, DAML_JSON_API_URL_DEFAULT } from '../shared/damlnaut.ts';
import type { CreatedEvent } from '../shared/jsonLedgerApi.ts';

const ledger = new LedgerContext(process.env.DAML_JSON_API_URL ?? DAML_JSON_API_URL_DEFAULT);
const statePath = new URL('../deploy/persistence/evidence.json', import.meta.url);
const boot = await ledger.ensureReady();
const one = (events: CreatedEvent[], entity: string, symbol?: string) => {
  const event = events.find((e) => e.templateId.endsWith(`:${entity}`) && (!symbol || e.createArgument.symbol === symbol));
  assert(event, `Missing ${entity}`);
  return event;
};
const exercise = (party: string, target: CreatedEvent, choice: string, choiceArgument: Record<string, unknown>) =>
  ledger.client.submitAndWait({
    userId: LEDGER_USER,
    commandId: randomUUID(),
    actAs: [party],
    commands: [{ ExerciseCommand: { templateId: byPackageName(target.templateId), contractId: target.contractId, choice, choiceArgument } }],
  });
const allocate = async () => {
  const { party } = (
    await ledger.client.allocateParty({ partyIdHint: `persist-${randomUUID()}`, synchronizerId: await ledger.resolveSynchronizerId() })
  ).partyDetails;
  await ledger.client.grantActAs(LEDGER_USER, party);
  return party;
};

if (process.argv[2] === 'verify') {
  const prior = JSON.parse(await readFile(statePath, 'utf8'));
  assert.equal(boot.issuer, prior.issuer);
  assert.deepEqual(boot.flagIssuers, prior.flagIssuers);
  assert.equal(await ledger.resolveSynchronizerId(), prior.synchronizer);
  for (const item of prior.contracts) {
    const events = await ledger.client.activeContractsFor(item.party);
    assert(events.some((e) => e.contractId === item.cid), `Lost ${item.cid}`);
  }
  await allocate();
  console.log('PASS: identical issuer, issuer contracts, synchronizer, player parties and recorded contracts; new write succeeded.');
} else {
  const contracts: { party: string; cid: string }[] = [];
  const party = await allocate();
  await exercise(party, one(await ledger.bootstrapLevel(0, party), 'Level0Instance'), 'SubmitLevel0', {});
  const zero = await ledger.verifyLevel(0, party);
  assert(zero.flag, zero.message);
  contracts.push({ party, cid: zero.flag.contractId });
  for (const symbol of ['ALPHA', 'BETA', 'GAMMA']) {
    const player = await allocate();
    const markets = await ledger.bootstrapLevel(1, player);
    await exercise(player, one(markets, 'Market', 'ALPHA'), 'Open', { size: '1.0', instanceId: randomUUID() });
    const target = one(markets, 'Market', symbol);
    await exercise(player, one(await ledger.bootstrapLevel(1, player), 'Position'), 'Settle', { marketCid: target.contractId });
    const result = await ledger.verifyLevel(1, player);
    assert.equal(Boolean(result.flag), symbol === 'BETA', result.message);
    contracts.push({ party: player, cid: target.contractId });
    if (result.flag) contracts.push({ party: player, cid: result.flag.contractId });
    console.log(`PASS: ${symbol} submission succeeds, flag=${Boolean(result.flag)}`);
  }
  await mkdir(new URL('.', statePath), { recursive: true });
  await writeFile(
    statePath,
    JSON.stringify({ issuer: boot.issuer, flagIssuers: boot.flagIssuers, synchronizer: await ledger.resolveSynchronizerId(), contracts }, null, 2),
  );
  console.log('PASS: Level 0 flag and Level 1 outcomes; saved persistence evidence.');
}
