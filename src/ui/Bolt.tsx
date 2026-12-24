import { DIFFICULTY_NAMES, type Difficulty } from '../cases';

const BOLT = 'M14 2 4 14h7l-1 8 10-12h-7Z';
// Where the fill starts, from the top. Each step adds a quarter of the bolt's area.
const FILL_TOP: Record<Difficulty, number> = { 1: 13.9, 2: 12, 3: 10.1, 4: 0 };

/** Difficulty as a thunderbolt that fills up: a quarter for 1, full for 4. */
export function Bolt({ level }: { level: Difficulty }) {
  const top = FILL_TOP[level];
  const name = DIFFICULTY_NAMES[level];
  return (
    <span className="bolt" role="img" aria-label={`Difficulty: ${name}, ${level} of 4`} title={`Difficulty: ${name}`}>
      <svg viewBox="2 1 20 22" aria-hidden="true">
        {/* The inner svg clips the solid bolt to its lower part. */}
        <svg y={top} width="24" height={24 - top} viewBox={`0 ${top} 24 ${24 - top}`}>
          <path className="bolt-fill" d={BOLT} />
        </svg>
        <path className="bolt-line" d={BOLT} />
      </svg>
    </span>
  );
}
