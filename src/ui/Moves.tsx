// The attack panel of each case. Before sign-in the panels show what the
// curator will seed, so a visitor can plan a move without an account.
import { useState } from 'react';
import {
  CHOICE_BUY,
  CHOICE_DELIVER,
  CHOICE_SETTLE,
  CHOICE_SPLIT,
  CHOICE_SUBMIT_LEVEL0,
  CHOICE_TAKE,
  ENT_CREDIT,
  ENT_GATEWAY,
  ENT_HOLDING,
  ENT_LEVEL0_INSTANCE,
  ENT_MARKET,
  ENT_ORDER,
  ENT_POSITION,
  ENT_PRIZE_VAULT,
  ENT_RECEIPT,
  LEVEL1_MARKET_CONFIGS,
  LEVEL2_ORDER_CONFIGS,
  LEVEL3_ISSUED_AMOUNT,
  LEVEL3_VAULT_PRICE,
  LEVEL4_DEFAULT_MESSAGE,
  MOD_LEVEL0,
  MOD_LEVEL1,
  MOD_LEVEL2,
  MOD_LEVEL3,
  MOD_LEVEL4,
  templateId,
  type HoldingPayload,
  type LedgerRecord,
  type MarketPayload,
  type OrderPayload,
} from '../../shared/damlnaut';
import { matchesTemplateIdBrowser } from '../canton/templateMatch';
import type { Case } from '../cases';
import { HOME_MARKET, type Account, type CaseState, type Move } from '../useGame';

export type PanelProps = {
  c: Case;
  state: CaseState;
  account: Account;
  play: (move: Move) => void;
};

function pick<T>(contracts: LedgerRecord[], module: string, entity: string): LedgerRecord<T>[] {
  const id = templateId(module, entity);
  return contracts.filter((r) => matchesTemplateIdBrowser(r.templateId, id)) as LedgerRecord<T>[];
}

function need<T>(value: T | undefined, what: string): T {
  if (!value) throw new Error(`${what} is no longer on the ledger. The list has been refreshed; try again.`);
  return value;
}

const isBusy = (state: CaseState) => ['loading', 'signing', 'verifying'].includes(state.phase);

function Run({ state, account, label, onClick, secondary }: Omit<PanelProps, 'c' | 'play'> & {
  label: string;
  onClick: () => void;
  secondary?: boolean;
}) {
  const wait =
    account === 'waking'
      ? 'Ledger is waking up…'
      : account === 'restoring'
        ? 'Restoring your session…'
        : account === 'signing-in'
          ? 'Signing you in…'
          : state.phase === 'loading'
            ? 'Loading contracts…'
            : state.phase === 'signing'
              ? 'Approve in the wallet window…'
              : state.phase === 'verifying'
                ? 'Verifier is checking…'
                : null;
  return (
    <button className={`button ${secondary ? 'button-line' : ''}`} disabled={wait !== null} onClick={onClick}>
      {secondary ? label : (wait ?? label)}
    </button>
  );
}

type Option = { id: string; title: string; note: string; warn?: boolean };

function Options({ name, legend, options, value, onChange, disabled }: {
  name: string;
  legend: string;
  options: Option[];
  value: string;
  onChange: (id: string) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className="options" disabled={disabled}>
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o.id} className={`option ${value === o.id ? 'selected' : ''}`}>
          <input type="radio" name={name} checked={value === o.id} onChange={() => onChange(o.id)} />
          <span className="option-title">{o.title}</span>
          <span className={`option-note ${o.warn ? 'warn' : ''}`}>{o.note}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function MovePanel(props: PanelProps) {
  switch (props.c.num) {
    case 0:
      return <ProofMoves {...props} />;
    case 1:
      return <MarketMoves {...props} />;
    case 2:
      return <OrderMoves {...props} />;
    case 3:
      return <VaultMoves {...props} />;
    case 4:
      return <GatewayMoves {...props} />;
  }
}

const uniqueId = (c: Case) => `${c.tag}-${crypto.randomUUID().slice(0, 8)}`;

function ProofMoves({ c, state, account, play }: PanelProps) {
  const instance = pick(state.contracts, MOD_LEVEL0, ENT_LEVEL0_INSTANCE)[0];
  return (
    <>
      <ol className="two-step">
        <li className={instance ? 'step-done' : 'step-now'}>Create your Level0Instance</li>
        <li className={instance ? 'step-now' : ''}>Exercise SubmitLevel0 on it</li>
      </ol>
      {instance ? (
        <Run
          state={state}
          account={account}
          label="Submit the proof"
          onClick={() =>
            play({
              label: 'Submitted the proof',
              run: (ledger, contracts) =>
                ledger.exercise('l0-submit', c.tag, need(pick(contracts, MOD_LEVEL0, ENT_LEVEL0_INSTANCE)[0], 'Your instance'), CHOICE_SUBMIT_LEVEL0, {}),
            })
          }
        />
      ) : (
        <Run
          state={state}
          account={account}
          label="Create the instance"
          onClick={() =>
            play({
              label: 'Created the instance',
              run: async (ledger, contracts) => {
                // A returning player may already have one.
                if (!pick(contracts, MOD_LEVEL0, ENT_LEVEL0_INSTANCE)[0]) await ledger.createLevel0Instance(uniqueId(c));
                return { updateId: null, proof: null };
              },
            })
          }
        />
      )}
    </>
  );
}

function MarketMoves({ c, state, account, play }: PanelProps) {
  const position = pick(state.contracts, MOD_LEVEL1, ENT_POSITION)[0];
  const [symbol, setSymbol] = useState<string>(HOME_MARKET);
  const market = (contracts: LedgerRecord[], name: string) =>
    need(pick<MarketPayload>(contracts, MOD_LEVEL1, ENT_MARKET).find((m) => m.payload.symbol === name), `Market ${name}`);
  return (
    <>
      <ol className="two-step">
        <li className={position ? 'step-done' : 'step-now'}>Open a position on {HOME_MARKET}</li>
        <li className={position ? 'step-now' : ''}>Settle it</li>
      </ol>
      <Options
        name="market"
        legend="Settle against"
        value={symbol}
        onChange={setSymbol}
        disabled={!position || isBusy(state)}
        options={LEVEL1_MARKET_CONFIGS.map((m) => ({
          id: m.symbol,
          title: m.symbol,
          note: `price ${m.price}${m.symbol === HOME_MARKET ? ', your position’s market' : ''}`,
        }))}
      />
      {position ? (
        <Run
          state={state}
          account={account}
          label={`Settle against ${symbol}`}
          onClick={() =>
            play({
              label: `Settled against ${symbol}`,
              run: (ledger, contracts) =>
                ledger.exercise('l1-settle', c.tag, need(pick(contracts, MOD_LEVEL1, ENT_POSITION)[0], 'Your position'), CHOICE_SETTLE, {
                  marketCid: market(contracts, symbol).contractId,
                }),
            })
          }
        />
      ) : (
        <Run
          state={state}
          account={account}
          label="Open the position"
          onClick={() =>
            play({
              label: `Opened a position on ${HOME_MARKET}`,
              run: async (ledger, contracts) => {
                if (!pick(contracts, MOD_LEVEL1, ENT_POSITION)[0]) {
                  await ledger.createLevel1Position(market(contracts, HOME_MARKET).contractId, uniqueId(c));
                }
                return { updateId: null, proof: null };
              },
            })
          }
        />
      )}
      {state.attempts.some((a) => a.result === 'rejected') && !position && (
        <p className="panel-note">Settling uses up a position. Open a new one to try again.</p>
      )}
    </>
  );
}

function OrderMoves({ c, state, account, play }: PanelProps) {
  const orders = pick<OrderPayload>(state.contracts, MOD_LEVEL2, ENT_ORDER);
  const [label, setLabel] = useState<string>(LEVEL2_ORDER_CONFIGS[0].label);
  const now = Date.now();
  const options: Option[] = LEVEL2_ORDER_CONFIGS.map((config) => {
    const live = orders.find((o) => o.payload.label === config.label);
    const expires = live ? Date.parse(live.payload.expiresAt) : now + config.expiresInMinutes * 60_000;
    return { id: config.label, title: config.label, note: `price ${config.price}, ${relative(expires - now)}`, warn: expires <= now };
  });
  return (
    <>
      <Options name="order" legend="Exercise Take on" value={label} onChange={setLabel} options={options} disabled={isBusy(state)} />
      <Run
        state={state}
        account={account}
        label={`Take ${label}`}
        onClick={() =>
          play({
            label: `Took ${label}`,
            run: (ledger, contracts) =>
              ledger.exercise(
                `l2-take-${label.toLowerCase()}`,
                c.tag,
                need(pick<OrderPayload>(contracts, MOD_LEVEL2, ENT_ORDER).find((o) => o.payload.label === label), `Order ${label}`),
                CHOICE_TAKE,
                {},
              ),
          })
        }
      />
    </>
  );
}

function relative(ms: number): string {
  const minutes = Math.round(Math.abs(ms) / 60_000);
  const amount =
    minutes < 60 ? [minutes, 'minute'] : minutes < 48 * 60 ? [Math.round(minutes / 60), 'hour'] : [Math.round(minutes / 1440), 'day'];
  const text = `${amount[0]} ${amount[1]}${amount[0] === 1 ? '' : 's'}`;
  return ms <= 0 ? `expired ${text} ago` : `expires in ${text}`;
}

function VaultMoves({ c, state, account, play }: PanelProps) {
  const live = pick<HoldingPayload>(state.contracts, MOD_LEVEL3, ENT_HOLDING);
  const holdings = live.length > 0 ? live.map((h) => ({ id: h.contractId, amount: h.payload.amount })) : [{ id: '', amount: LEVEL3_ISSUED_AMOUNT }];
  const [selected, setSelected] = useState('');
  const [split, setSplit] = useState('30.0');
  const holding = holdings.find((h) => h.id === selected) ?? holdings[0];
  const amount = decimal(split);
  // Planned before sign-in: the holding has no id yet, so match it by amount.
  const resolve = (contracts: LedgerRecord[]) => {
    const all = pick<HoldingPayload>(contracts, MOD_LEVEL3, ENT_HOLDING);
    return need(all.find((h) => h.contractId === holding.id) ?? all.find((h) => Number(h.payload.amount) === Number(holding.amount)), 'That holding');
  };
  return (
    <>
      <Options
        name="holding"
        legend="Your holdings"
        value={holding.id}
        onChange={setSelected}
        disabled={isBusy(state)}
        options={holdings.map((h) => ({ id: h.id, title: `${trim(h.amount)} tokens`, note: h.id ? `${h.id.slice(0, 8)}…` : 'issued by the curator' }))}
      />
      <div className="field">
        <label htmlFor="split">Split off</label>
        <div className="field-row">
          <input id="split" inputMode="text" value={split} onChange={(e) => setSplit(e.target.value)} disabled={isBusy(state)} aria-invalid={amount === null} />
          <Run
            secondary
            state={state}
            account={account}
            label="Split"
            onClick={() =>
              amount !== null &&
              play({
                label: `Split ${trim(holding.amount)} with ${amount}`,
                run: (ledger, contracts) => ledger.exercise('l3-split', c.tag, resolve(contracts), CHOICE_SPLIT, { splitAmount: amount }),
              })
            }
          />
        </div>
        {amount === null && <p className="field-error">Enter a number, for example 30.0.</p>}
      </div>
      <Run
        state={state}
        account={account}
        label={`Buy the ${LEVEL3_VAULT_PRICE} prize with ${trim(holding.amount)}`}
        onClick={() =>
          play({
            label: `Tried to buy with ${trim(holding.amount)}`,
            run: (ledger, contracts) =>
              ledger.exercise('l3-buy', c.tag, need(pick(contracts, MOD_LEVEL3, ENT_PRIZE_VAULT)[0], 'The vault'), CHOICE_BUY, {
                holdingCid: resolve(contracts).contractId,
              }),
          })
        }
      />
    </>
  );
}

/** Daml Decimals travel as strings such as "250.0" and allow 10 decimal places. */
function decimal(input: string): string | null {
  const text = input.trim();
  if (!/^-?\d+(\.\d{1,10})?$/.test(text)) return null;
  return text.includes('.') ? text : `${text}.0`;
}

const trim = (amount: string) => amount.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0*$/, '.0');

function GatewayMoves({ c, state, account, play }: PanelProps) {
  const [draft, setDraft] = useState(JSON.stringify(LEVEL4_DEFAULT_MESSAGE, null, 2));
  const receipts = pick(state.contracts, MOD_LEVEL4, ENT_RECEIPT).length;
  const credits = pick(state.contracts, MOD_LEVEL4, ENT_CREDIT).length;
  let message: Record<string, unknown> | null = null;
  try {
    message = JSON.parse(draft) as Record<string, unknown>;
  } catch {
    // Shown under the editor.
  }
  const callback = (message?.callback as { tag?: string } | undefined)?.tag ?? 'unknown callback';
  return (
    <>
      <div className="field">
        <label htmlFor="message">Message to deliver</label>
        <textarea id="message" rows={9} spellCheck={false} value={draft} onChange={(e) => setDraft(e.target.value)} disabled={isBusy(state)} aria-invalid={!message} />
        {!message && <p className="field-error">This is not valid JSON yet.</p>}
      </div>
      <p className="panel-note">
        On the ledger: {receipts} {receipts === 1 ? 'receipt' : 'receipts'}, {credits} {credits === 1 ? 'credit' : 'credits'}.
      </p>
      <Run
        state={state}
        account={account}
        label="Deliver the message"
        onClick={() =>
          message &&
          play({
            label: `Delivered ${callback}`,
            run: (ledger, contracts) =>
              ledger.exercise('l4-deliver', c.tag, need(pick(contracts, MOD_LEVEL4, ENT_GATEWAY)[0], 'The gateway'), CHOICE_DELIVER, { message }),
          })
        }
      />
    </>
  );
}
