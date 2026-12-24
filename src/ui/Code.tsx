import { useState } from 'react';

const KEYWORDS = new Set(
  'module where import template with signatory observer choice nonconsuming controller do let if then else case of data deriving ensure pure create fetch archive this'.split(' '),
);
const TOKEN = /(--.*$)|("(?:[^"\\]|\\.)*")|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_][\w']*\b)/g;

function highlight(line: string) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of line.matchAll(TOKEN)) {
    const kind = m[1] ? 'comment' : m[2] ? 'string' : m[3] ? 'number' : KEYWORDS.has(m[0]) ? 'keyword' : /^[A-Z]/.test(m[0]) ? 'type' : null;
    if (!kind) continue;
    out.push(line.slice(last, m.index), <span key={m.index} className={`tok-${kind}`}>{m[0]}</span>);
    last = m.index + m[0].length;
  }
  out.push(line.slice(last));
  return out;
}

/** Daml source with line numbers. Click a number to mark a suspicious line. */
export function Code({ source, label }: { source: string; label: string }) {
  const [marked, setMarked] = useState<ReadonlySet<number>>(new Set());
  const toggle = (n: number) =>
    setMarked((current) => {
      const next = new Set(current);
      if (!next.delete(n)) next.add(n);
      return next;
    });
  return (
    <div className="code" role="region" aria-label={label} tabIndex={0}>
      <div className="code-lines">
        {source.split('\n').map((line, i) => (
          <div key={i} className={`code-line ${marked.has(i) ? 'marked' : ''}`}>
            <button
              className="code-number"
              aria-pressed={marked.has(i)}
              aria-label={`Mark line ${i + 1}`}
              onClick={() => toggle(i)}
            >
              {i + 1}
            </button>
            <code>{highlight(line)}</code>
          </div>
        ))}
      </div>
    </div>
  );
}
