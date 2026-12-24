// What wins each level, the flag it pays, and the report shown after a solve.
// None of it lives in this repository: it is read from the environment (or, for
// local work, a file that git ignores), so the page and the public source never
// carry the answers.
import { existsSync, readFileSync } from 'node:fs';
import type { CaseReport, LevelIssuerConfig } from '../shared/damlnaut.js';
import { LEVEL_TAGS } from '../shared/damlnaut.js';

export type LevelAnswer = LevelIssuerConfig & { report: CaseReport };

const HELP =
  'Set LEVEL_ANSWERS (JSON, or base64 of it) or point LEVEL_ANSWERS_FILE at a JSON file. ' +
  'For local work copy answers.example.json to answers.local.json and fill it in.';

function read(): string {
  const inline = (process.env.LEVEL_ANSWERS ?? '').trim();
  if (inline) return inline.startsWith('{') ? inline : Buffer.from(inline, 'base64').toString('utf8');
  const file = (process.env.LEVEL_ANSWERS_FILE ?? '').trim() || 'answers.local.json';
  if (existsSync(file)) return readFileSync(file, 'utf8');
  throw new Error(`The level answers are not configured. ${HELP}`);
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

export function parseAnswers(raw: string): Record<string, LevelAnswer> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`The level answers are not valid JSON. ${HELP}`);
  }
  const answers: Record<string, LevelAnswer> = {};
  for (const level of LEVEL_TAGS) {
    const entry = (parsed as Record<string, Partial<LevelAnswer> | undefined>)?.[level];
    const report = entry?.report;
    const fix = report?.fix;
    if (
      !entry ||
      !text(entry.expectedProof) ||
      !text(entry.flagValue) ||
      !report ||
      !text(report.rootCause) ||
      !text(report.lesson) ||
      !Array.isArray(fix) ||
      !fix.every((line) => typeof line === 'string')
    ) {
      // Never echo the values: this message reaches the logs.
      throw new Error(`The level answers have no complete entry for ${level}. ${HELP}`);
    }
    answers[level] = {
      level,
      expectedProof: entry.expectedProof,
      flagValue: entry.flagValue,
      report: { rootCause: report.rootCause, fix, lesson: report.lesson },
    };
  }
  return answers;
}

export const ANSWERS = parseAnswers(read());
export const LEVEL_ISSUER_CONFIGS: readonly LevelIssuerConfig[] = LEVEL_TAGS.map((level) => {
  const { expectedProof, flagValue } = ANSWERS[level];
  return { level, expectedProof, flagValue };
});
