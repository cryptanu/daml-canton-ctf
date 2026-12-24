import level0Source from '../daml/Damlnaut/Level0.daml?raw';
import level1Source from '../daml/Damlnaut/Level1.daml?raw';
import level2Source from '../daml/Damlnaut/Level2.daml?raw';
import level3Source from '../daml/Damlnaut/Level3.daml?raw';
import level4Source from '../daml/Damlnaut/Level4.daml?raw';

export type CaseNum = 0 | 1 | 2 | 3 | 4;

/** 1 is the gentlest, 4 the hardest. Shown as a bolt that fills up. */
export type Difficulty = 1 | 2 | 3 | 4;
export const DIFFICULTY_NAMES: Record<Difficulty, string> = { 1: 'Warm-up', 2: 'Easy', 3: 'Medium', 4: 'Hard' };

export type Case = {
  num: CaseNum;
  /** URL slug. */
  slug: string;
  /** Level tag on the ledger (FlagProof.level). */
  tag: string;
  title: string;
  tagline: string;
  difficulty: Difficulty;
  // Shown before the case is solved: none of these may give the bug away.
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
    difficulty: 1,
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
    lesson: 'A choice runs with the authority of its controller and the contract’s signatories. Every case is played through choices like this one.',
  },
  {
    num: 1,
    slug: 'settlement-day',
    tag: 'level-1',
    title: 'Settlement Day',
    tagline: 'Open a position and collect when it settles',
    difficulty: 2,
    brief:
      'The curator runs three small markets: ALPHA trades at 1.0, BETA at 100.0 and GAMMA at 12.5. Your positions are on ALPHA. Settling a position closes it and records your profit.',
    goal: 'Close a position with a profit of 99.0.',
    hints: [
      'Open a position and settle it once. Then read its entry in Logs to see what was recorded.',
      'Write down the formula Settle uses for the profit. What would each term have to be to reach 99.0?',
      'Take the terms one at a time. Where does each value come from?',
    ],
    fileName: 'Level1.daml',
    code: level1Source,
    rootCause: 'Settle takes the closing market from the caller and never checks that it is the one the position was opened on. A position opened on ALPHA at 1.0 could close at the 100.0 price of BETA, for a profit it never earned.',
    fix: ['assertMsg "WRONG_MARKET" (marketCid == market)'],
    lesson: 'Treat every contract ID a caller supplies as untrusted input.',
  },
  {
    num: 2,
    slug: 'order-book',
    tag: 'level-2',
    title: 'Order Book',
    tagline: 'Trade against the curator’s sell orders',
    difficulty: 2,
    brief:
      'The curator runs a small order book and has posted three sell orders for you. Taking an order fills it and records the price you paid.',
    goal: 'Get a fill that the order book should have refused.',
    hints: [
      'Take any order first. Then read its entry in Logs to see what was recorded.',
      'Put the three orders side by side and compare them field by field.',
      'Read Take as if you were the seller. Would you be happy with every fill it allows?',
    ],
    fileName: 'Level2.daml',
    code: level2Source,
    rootCause: 'Every order has an expiresAt, but Take never checks the time at all. SELL-80 had expired before you saw it, and it still filled at its old price.',
    fix: ['now <- getTime', 'assertMsg "ORDER_EXPIRED" (now < expiresAt)'],
    lesson: 'A deadline stored on a contract does nothing by itself. Every choice that depends on it must check it.',
  },
  {
    num: 3,
    slug: 'prize-vault',
    tag: 'level-3',
    title: 'Prize Vault',
    tagline: 'Buy a prize from the curator’s vault',
    difficulty: 3,
    brief:
      'The curator runs a vault that sells a prize for 250.0 tokens. You have been issued one holding of 100.0, and the curator will not issue more.',
    goal: 'Buy the 250.0 prize.',
    hints: [
      'Try to buy with 100.0. The vault refuses, and you keep your tokens.',
      'The vault looks at one holding at a time. Where do holdings come from?',
      'Find the code that creates a Holding. What does it promise about the new ones?',
    ],
    fileName: 'Level3.daml',
    code: level3Source,
    rootCause: 'Split accepts any amount, even one larger than the holding or below zero. The two halves still add up to 100.0, but one of them is worth more than everything you were issued.',
    fix: ['ensure amount > 0.0'],
    lesson: 'Conserving the total is not enough. Check each amount.',
  },
  {
    num: 4,
    slug: 'the-relayer',
    tag: 'level-4',
    title: 'The Relayer',
    tagline: 'Carry messages for a cross-chain gateway',
    difficulty: 4,
    brief:
      'You run the relayer for a cross-chain gateway. When a message arrives from the other chain, you deliver it and the ledger keeps a receipt. The same ledger holds credits, which are the curator’s to give.',
    goal: 'Hold a Credit signed by the curator.',
    hints: [
      'Deliver the default message first and see what it leaves on the ledger.',
      'Go through the message one field at a time. Who writes it, and who acts on it?',
      'Read the data types at the top of the file. What can a message contain?',
      'The editor takes JSON. A variant is written { "tag": "…", "value": … }, and numbers are written as strings.',
    ],
    fileName: 'Level4.daml',
    code: level4Source,
    rootCause: 'Deliver runs whatever callback the message names, with the curator’s authority. The relayer writes the message, so the relayer decides what the curator signs.',
    fix: ['assertMsg "CALLBACK_NOT_ALLOWED" (message.callback == LogReceipt)'],
    lesson: 'A narrow role must not choose what a wider authority does.',
  },
];

export const caseBySlug = (slug: string) => CASES.find((c) => c.slug === slug) ?? null;
