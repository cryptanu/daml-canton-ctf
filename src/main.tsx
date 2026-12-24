import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CASES, caseBySlug, DIFFICULTY_NAMES, type Case } from './cases';
import { Bolt } from './ui/Bolt';
import { Code } from './ui/Code';
import { Hints } from './ui/Hints';
import { MovePanel } from './ui/Moves';
import { useGame, type CaseState, type Game } from './useGame';
import './styles.css';

const REPO = 'https://github.com/cryptanu/daml-canton-ctf';

// -------- routes: #/  #/case/<slug>  #/case/<slug>/report  #/about --------

type Route = { page: 'home' } | { page: 'about' } | { page: 'case' | 'report'; c: Case };

function readRoute(): Route {
  const [first, slug, last] = window.location.hash.replace(/^#\/?/, '').split('/');
  if (first === 'about') return { page: 'about' };
  const c = first === 'case' ? caseBySlug(slug ?? '') : null;
  return c ? { page: last === 'report' ? 'report' : 'case', c } : { page: 'home' };
}

const caseHref = (c: Case) => `#/case/${c.slug}`;
const reportHref = (c: Case) => `${caseHref(c)}/report`;

function useRoute(): Route {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const onChange = () => {
      setRoute(readRoute());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

// -------- app --------

function App() {
  const route = useRoute();
  const game = useGame();
  const title = 'c' in route ? `${route.c.title} | Damlnaut` : 'Damlnaut | Find the bug in the Daml';
  useEffect(() => {
    document.title = title;
  }, [title]);

  return (
    <div className={`app ${route.page === 'case' ? 'app-bench' : ''}`}>
      <Header game={game} />
      <main>
        {route.page === 'home' && <Home game={game} />}
        {route.page === 'about' && <About />}
        {route.page === 'case' && <Bench key={route.c.slug} c={route.c} game={game} />}
        {route.page === 'report' && <Report key={route.c.slug} c={route.c} game={game} />}
      </main>
      <Footer />
    </div>
  );
}

function Header({ game }: { game: Game }) {
  const { account } = game;
  return (
    <header className="header">
      <a className="brand" href="#/">
        Damlnaut
      </a>
      <nav aria-label="Main">
        <a href="#/">Cases</a>
        <a href="#/about">How it works</a>
        {account === 'signed-in' ? (
          <span className="player">
            <span title={game.party ?? undefined}>{(game.player ?? 'guest').slice(0, 10)}</span>
            <button className="link" onClick={() => void game.signOut()}>
              Sign out
            </button>
          </span>
        ) : (
          <button className="button button-small" disabled={account !== 'signed-out'} onClick={() => void game.signIn()}>
            {account === 'waking'
              ? 'Ledger is waking up…'
              : account === 'restoring'
                ? 'Restoring…'
                : account === 'signing-in'
                  ? 'Signing in…'
                  : 'Play as guest'}
          </button>
        )}
      </nav>
      {game.accountError && (
        <p className="header-error" role="alert">
          {game.accountError}
        </p>
      )}
    </header>
  );
}

type Theme = 'light' | 'dark';

function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('damlnaut-theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return [
    theme,
    (next) => {
      localStorage.setItem('damlnaut-theme', next);
      setTheme(next);
    },
  ];
}

const THEMES: { id: Theme; label: string; icon: React.ReactNode }[] = [
  {
    id: 'light',
    label: 'Light theme',
    icon: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
      </>
    ),
  },
  { id: 'dark', label: 'Dark theme', icon: <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z" /> },
];

function Footer() {
  const [theme, setTheme] = useTheme();
  return (
    <footer className="footer">
      <a href={REPO}>Source on GitHub</a>
      <div className="themes" role="group" aria-label="Theme">
        {THEMES.map((t) => (
          <button key={t.id} className="icon-button" aria-label={t.label} title={t.label} aria-pressed={theme === t.id} onClick={() => setTheme(t.id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {t.icon}
            </svg>
          </button>
        ))}
      </div>
    </footer>
  );
}

function Home({ game }: { game: Game }) {
  const next = CASES.find((c) => !game.stateOf(c).flag) ?? null;
  const solved = CASES.filter((c) => game.stateOf(c).flag).length;
  return (
    <div className="home">
      <section className="intro">
        <h1>Find the bug in the Daml.</h1>
        <p>
          Small contracts with real mistakes, running on a live Canton ledger. Read any
          of them now.
        </p>
        {solved > 0 && (
          <p className="progress">
            {solved === CASES.length ? 'All cases solved. Well done.' : `${solved} of ${CASES.length} solved.`}
          </p>
        )}
      </section>
      <ul className="cases">
        {CASES.map((c) => {
          const done = !!game.stateOf(c).flag;
          const isNext = c === next;
          return (
            <li key={c.slug}>
              <a className={`case ${isNext ? 'case-next' : ''}`} href={caseHref(c)}>
                <span className="case-text">
                  <span className="case-title">{c.title}</span>
                  <span className="case-tagline">{c.tagline}</span>
                </span>
                <Bolt level={c.difficulty} />
                <span className={`case-state ${done ? 'solved' : ''}`}>{done ? 'Solved' : isNext ? 'Open case' : 'Open'}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Bench({ c, game }: { c: Case; game: Game }) {
  const state = game.stateOf(c);
  const { account, open } = game;
  const solved = !!state.flag;
  const logs = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (account === 'signed-in' && !state.loaded && !solved && state.phase === 'idle') void open(c);
  }, [account, state.loaded, state.phase, solved, open, c]);

  return (
    <div className="bench">
      <section className="bench-side">
        <div className="brief">
          <div className="brief-head">
            <h1>{c.title}</h1>
            <Bolt level={c.difficulty} />
          </div>
          <p>{c.brief}</p>
          <p className="goal">
            <strong>Your goal:</strong> {c.goal}
          </p>
        </div>
        {solved ? (
          <div className="panel">
            <p>You solved this case.</p>
            <a className="button" href={reportHref(c)}>
              Open your report
            </a>
          </div>
        ) : (
          <div className="panel">
            <MovePanel
              c={c}
              state={state}
              account={account}
              play={(move) =>
                void game.play(c, move).then((won) => {
                  if (won) window.location.hash = reportHref(c);
                  // The answer may land below the fold of a short sidebar.
                  else logs.current?.scrollIntoView({ block: 'nearest' });
                })
              }
            />
            {account !== 'signed-in' && (
              <p className="panel-note">
                {account === 'waking'
                  ? 'The ledger sleeps when nobody is playing and takes about 20 seconds to start. Keep reading.'
                  : 'Your first move signs you in as a guest. No account or wallet needed.'}
              </p>
            )}
            {state.error && (
              <p className="panel-error" role="alert">
                {state.error}
              </p>
            )}
          </div>
        )}
        {!solved && <Hints hints={c.hints} />}
        <div ref={logs}>
          <Logs entries={state.attempts} />
        </div>
      </section>
      <section className="bench-code">
        <div className="pane-head">
          <h2>{c.fileName}</h2>
          <span>Click a line number to mark it</span>
        </div>
        <Code source={c.code.trim()} label={`Source of ${c.fileName}`} />
      </section>
    </div>
  );
}

const RESULT_TEXT = { accepted: 'Accepted', rejected: 'Rejected', done: 'Done', failed: 'Failed' } as const;

function Logs({ entries }: { entries: CaseState['attempts'] }) {
  const box = useRef<HTMLDivElement>(null);
  // Newest entry last, so keep the end in view.
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [entries.length]);
  return (
    <div className="logs">
      <h2>Logs</h2>
      <div ref={box} className="logs-box" role="log" aria-label="Logs" tabIndex={entries.length > 0 ? 0 : undefined}>
        {entries.length === 0 ? (
          <p className="empty">No logs yet. Each move you make lands here.</p>
        ) : (
          <ol>
            {entries.map((entry, i) => (
              <li key={i}>
                {entry.label}. <strong className={entry.result}>{RESULT_TEXT[entry.result]}</strong>
                {entry.result !== 'done' && <code>{entry.detail}</code>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

function Report({ c, game }: { c: Case; game: Game }) {
  const state = game.stateOf(c);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (state.flag) heading.current?.focus();
  }, [state.flag]);

  // A case solved on an earlier visit: the flag is on the ledger, the report is
  // with the backend. Ask once per visit to this page.
  const asked = useRef<string | null>(null);
  const signedIn = game.account === 'signed-in';
  useEffect(() => {
    if (!state.flag || state.report || !signedIn || asked.current === c.tag) return;
    asked.current = c.tag;
    void game.loadReport(c);
  }, [state.flag, state.report, signedIn, game, c]);

  if (!state.flag) {
    const waiting = game.account === 'waking' || game.account === 'restoring';
    return (
      <div className="plain">
        <h1>{waiting ? 'Looking for your report…' : 'No report yet'}</h1>
        <p>{waiting ? 'The ledger is waking up.' : 'The report opens once you solve this case.'}</p>
        <a className="button" href={caseHref(c)}>
          Open {c.title}
        </a>
      </div>
    );
  }

  const report = state.report;
  const tries = state.attempts.filter((a) => a.result === 'accepted' || a.result === 'rejected').length;
  const index = CASES.indexOf(c);
  const next = [...CASES.slice(index + 1), ...CASES.slice(0, index)].find((other) => !game.stateOf(other).flag);
  return (
    <div className="report-page">
      <article className="report">
        <div className="report-head">
          <h1 ref={heading} tabIndex={-1}>
            {c.title}
          </h1>
          <p className="solved">Solved{tries > 0 && `, ${tries} ${tries === 1 ? 'attempt' : 'attempts'}`}</p>
        </div>
        {report ? (
          <>
            <h2>{report.fix.length > 0 ? 'Root cause' : 'What happened'}</h2>
            <p>{report.rootCause}</p>
            {report.fix.length > 0 && (
              <>
                <h2>Fix</h2>
                <pre className="fix">{report.fix.map((line) => `+ ${line}`).join('\n')}</pre>
              </>
            )}
            <h2>Lesson</h2>
            <p>{report.lesson}</p>
          </>
        ) : (
          <p className="empty" role="status">
            {state.error ?? 'Loading your report…'}
          </p>
        )}
        <h2>Flag</h2>
        <p>
          <code className="flag">{state.flag}</code>
        </p>
      </article>
      <aside className="report-next">
        {next ? (
          <>
            <h2>Next case</h2>
            <p>
              {next.title}: {next.tagline.toLowerCase()}. {DIFFICULTY_NAMES[next.difficulty]}.
            </p>
            <a className="button" href={caseHref(next)}>
              Open {next.title}
            </a>
          </>
        ) : (
          <>
            <h2>That’s all of them</h2>
            <p>You solved every case. Know a Daml bug worth teaching? Add one.</p>
            <a className="button" href={`${REPO}/blob/main/CONTRIBUTING.md`}>
              Contribute a case
            </a>
          </>
        )}
        <Share c={c} tries={tries} />
        <a className="quiet" href={caseHref(c)}>
          Back to the code
        </a>
      </aside>
    </div>
  );
}

/** Shares the result without the flag or the fix. */
function Share({ c, tries }: { c: Case; tries: number }) {
  const [done, setDone] = useState(false);
  const share = async () => {
    const url = `${window.location.origin}${window.location.pathname}${caseHref(c)}`;
    const effort = tries > 0 ? ` in ${tries} ${tries === 1 ? 'attempt' : 'attempts'}` : '';
    const text = `I solved “${c.title}” (${DIFFICULTY_NAMES[c.difficulty].toLowerCase()}) on Damlnaut${effort}. Can you find the bug?`;
    if (navigator.share) {
      await navigator.share({ title: 'Damlnaut', text, url }).catch(() => undefined);
      return;
    }
    await navigator.clipboard.writeText(`${text} ${url}`);
    setDone(true);
  };
  return (
    <button className="button button-line" onClick={() => void share()}>
      {done ? 'Copied, without spoilers' : 'Share, without spoilers'}
    </button>
  );
}

function About() {
  return (
    <div className="plain">
      <h1>How it works</h1>
      <p>
        Damlnaut teaches Daml security by letting you exploit broken contracts. Every move is a real transaction on a
        Canton ledger, signed by you.
      </p>
      <h2>Playing</h2>
      <p>
        Your first move creates a guest account with its own party on the ledger. Each move opens a small wallet window
        where you approve the transaction. The same browser keeps the same guest.
      </p>
      <h2>Winning</h2>
      <p>
        Each vulnerable contract writes a FlagProof that records what you did. The verifier, a separate party, checks that
        proof and creates your Flag. You can’t create one yourself, because the verifier has to sign it.
      </p>
      <h2>Good to know</h2>
      <p>
        This is a private sandbox, so nothing here has value and accounts may be reset. The ledger sleeps when nobody is
        playing, which is why the first visit can take a moment.
      </p>
      <p>
        <a href={REPO}>Source code</a> and <a href={`${REPO}/blob/main/CONTRIBUTING.md`}>how to add a case</a> are on
        GitHub.
      </p>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
