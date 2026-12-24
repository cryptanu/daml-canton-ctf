import { useRef, useState } from 'react';

/**
 * Buttons for the hints seen so far plus the next one. A hint pops out for
 * 10 seconds; the draining bar is the timer, so pausing one pauses the other.
 */
export function Hints({ hints }: { hints: string[] }) {
  const [seen, setSeen] = useState(0);
  // `run` changes on every click, so replaying a hint restarts its countdown.
  const [open, setOpen] = useState<{ index: number; run: number } | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const show = (index: number) => {
    setSeen((n) => Math.max(n, index + 1));
    setOpen((current) => ({ index, run: (current?.run ?? 0) + 1 }));
  };
  const close = () => {
    setOpen(null);
    // The pop-out can't report these once it is gone.
    setHovered(false);
    setFocused(false);
  };
  const dismiss = () => {
    if (open) buttons.current[open.index]?.focus();
    close();
  };

  return (
    <div className="hints" onKeyDown={(e) => e.key === 'Escape' && dismiss()}>
      <div className="hint-buttons">
        {hints.slice(0, seen + 1).map((_, i) => (
          <button
            key={i}
            ref={(el) => {
              buttons.current[i] = el;
            }}
            className={`button button-small button-line ${i < seen ? 'hint-seen' : ''}`}
            title={i < seen ? 'Show this hint again' : undefined}
            onClick={() => show(i)}
          >
            {i < seen ? `Hint ${i + 1}` : `Hint ${i + 1} of ${hints.length}`}
          </button>
        ))}
      </div>
      {/* Always present, so screen readers notice a hint arriving in it. */}
      <div role="status">
        {open && (
          <div
            key={open.run}
            className={`hint-pop ${hovered || focused ? 'paused' : ''}`}
            // Not on enter: a hint that opens under a resting pointer must still time out.
            onPointerMove={(e) => e.pointerType === 'mouse' && setHovered(true)}
            onPointerLeave={() => setHovered(false)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
          >
            <div className="hint-head">
              <strong>
                Hint {open.index + 1} of {hints.length}
              </strong>
              <button className="icon-button" aria-label="Close hint" title="Close" onClick={dismiss}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
            <p>{hints[open.index]}</p>
            <div className="hint-timer" aria-hidden="true" onAnimationEnd={close} />
          </div>
        )}
      </div>
    </div>
  );
}
