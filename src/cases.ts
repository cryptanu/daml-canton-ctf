import level0Source from '../daml/Damlnaut/Level0.daml?raw';
import level1Source from '../daml/Damlnaut/Level1.daml?raw';
import level2Source from '../daml/Damlnaut/Level2.daml?raw';
import level3Source from '../daml/Damlnaut/Level3.daml?raw';
import level4Source from '../daml/Damlnaut/Level4.daml?raw';

export type CaseNum = 0 | 1 | 2 | 3 | 4;

export type Case = {
  num: CaseNum;
  /** URL slug. Links to a case are shared, so do not rename. */
  slug: string;
  /** Level tag on the ledger (FlagProof.level). */
  tag: string;
  title: string;
  tagline: string;
  difficulty: 'Warm-up' | 'Easy' | 'Medium' | 'Hard';
  /** Where the bug comes from, when it was published. */
  source: string | null;
  brief: string;
  goal: string;
  hints: string[];
  fileName: string;
  code: string;
  // Shown only after the case is solved.
  rootCause: string;
  fix: string[];
  lesson: string;
};

export const CASES: Case[] = [
  {
    num: 0,
    slug: 'the-bare-proof',
    tag: 'level-0',
    title: 'The bare proof',
    tagline: 'Sign a transaction and collect your first flag',
    difficulty: 'Warm-up',
    source: null,
    brief:
      'No bug here. This case shows how every other one works: you sign a transaction, the contract writes a proof to the ledger, and a verifier turns a correct proof into a flag.',
    goal: 'Submit the instance the curator gave you.',
    hints: [
      'The curator signed the instance. You control its one choice.',
      'SubmitLevel0 creates a FlagProof that you and the curator both sign. The verifier, not you, creates the flag.',
    ],
    fileName: 'Level0.daml',
    code: level0Source,
    rootCause: 'There was nothing to break. You signed one transaction and the verifier accepted your proof.',
    fix: [],
    lesson: 'A choice runs with the authority of its controller and the contract’s signatories. The next cases abuse that.',
  },
  {
    num: 1,
    slug: 'market-rebinding',
    tag: 'level-1',
    title: 'Market Rebinding',
    tagline: 'Settle a position against the wrong market',
    difficulty: 'Easy',
    source: null,
    brief:
      'You open a position on one market, ALPHA. Settling it should only ever use that market’s price. Settle takes the market as an argument.',
    goal: 'Settle your ALPHA position against a different market.',
    hints: [
      'Settle on ALPHA first and see what the verifier says.',
      'The position stores the market it was opened on. Where does Settle use that field?',
    ],
    fileName: 'Level1.daml',
    code: level1Source,
    rootCause: 'Settle fetches whichever market the caller passes in and never checks that it is the one the position was opened on.',
    fix: ['assertMsg "WRONG_MARKET" (marketCid == market)'],
    lesson: 'Treat every contract ID a caller supplies as untrusted input.',
  },
  {
    num: 2,
    slug: 'stale-order',
    tag: 'level-2',
    title: 'Stale Order',
    tagline: 'Fill an order after its expiry',
    difficulty: 'Easy',
    source: 'Published 2025 review of a Daml order-matching engine (Medium)',
    brief:
      'The curator has posted three sell orders, each with an expiry time. An expired order should be impossible to fill.',
    goal: 'Fill an order that has already expired.',
    hints: ['Take a live order first and see what the verifier says.', 'Take reads the ledger time. What does it do with the answer?'],
    fileName: 'Level2.daml',
    code: level2Source,
    rootCause: 'Take reads the ledger time but never compares it with expiresAt, so an expired order still fills at its old price.',
    fix: ['assertMsg "ORDER_EXPIRED" (now < expiresAt)'],
    lesson: 'Every path that settles must check the deadline again.',
  },
  {
    num: 3,
    slug: 'negative-remainder',
    tag: 'level-3',
    title: 'Negative Remainder',
    tagline: 'Spend more than you were issued',
    difficulty: 'Medium',
    source: 'Published 2025 and 2026 Daml reviews of token holding paths',
    brief:
      'The curator issued you one holding of 100.0 tokens and will not issue more. The prize costs 250.0. Holdings can be split in two.',
    goal: 'Buy the 250.0 prize.',
    hints: [
      'Try to buy with 100.0. The vault refuses, and you keep your tokens.',
      'The two halves of a split always add up to the original. Is that enough?',
      'What values does splitAmount accept?',
    ],
    fileName: 'Level3.daml',
    code: level3Source,
    rootCause: 'Split accepts a negative amount. The two halves still add up to 100.0, but one of them is worth more than the whole supply.',
    fix: ['ensure amount > 0.0'],
    lesson: 'Conserving the total is not enough. Check each amount.',
  },
  {
    num: 4,
    slug: 'forged-callback',
    tag: 'level-4',
    title: 'Forged Callback',
    tagline: 'Borrow the curator’s signature',
    difficulty: 'Hard',
    source: 'Published 2026 review of a cross-chain Daml integration (Medium)',
    brief:
      'You run the relayer for a cross-chain gateway. Your role is only meant to deliver messages and log receipts. Each message names the callback that runs after delivery.',
    goal: 'Make the curator mint credit for you.',
    hints: [
      'Deliver the default message first. It logs a receipt.',
      'The curator signed the gateway. Whose authority does a callback run with?',
      'Callback has two constructors. A Decimal is written as a string: { "tag": "…", "value": "1000.0" }.',
    ],
    fileName: 'Level4.daml',
    code: level4Source,
    rootCause: 'Deliver runs whatever callback the message names, with the curator’s authority. The relayer writes the message, so the relayer decides what the curator signs.',
    fix: ['assertMsg "CALLBACK_NOT_ALLOWED" (message.callback == LogReceipt)'],
    lesson: 'A narrow role must not choose what a wider authority does.',
  },
];

export const caseBySlug = (slug: string) => CASES.find((c) => c.slug === slug) ?? null;

/** The level files name their own bug in comments, so hide those until the case is solved. */
export function withoutComments(source: string): string {
  return source
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
