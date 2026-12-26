import { motion, LayoutGroup } from 'framer-motion';
import { spring } from '@/lib/motion';
import { useId } from 'react';

/** Where the arrow keys go: along the track and round its ends, Home and End to the first and last. */
function nextIndex(key, at, count) {
  if (key === 'ArrowRight' || key === 'ArrowDown') return (at + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (at - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return -1;
}

/** @param {{ options: Array<{ value: string, label: string, count?: import('react').ReactNode }>, value: string, onChange: (value: string) => void, ariaLabel?: string }} props */
export function Segmented({ options, value, onChange, ariaLabel = 'Options' }) {
  const gid = useId();
  const hasChosen = options.some((o) => o.value === value);
  const move = (event, at) => {
    const to = nextIndex(event.key, at, options.length);
    if (to < 0) return;
    event.preventDefault();
    event.currentTarget.parentElement?.querySelectorAll('[role="tab"]')[to]?.focus();
    onChange(options[to].value);
  };
  return (
    <LayoutGroup id={gid}>
      <div className="f-seg" role="tablist" aria-label={ariaLabel}>
        {options.map((o, at) => (
          <button key={o.value} role="tab"
            aria-selected={value === o.value}
            // One stop for the Tab key; the arrows move along the track.
            tabIndex={value === o.value || (!hasChosen && at === 0) ? 0 : -1}
            onKeyDown={(event) => move(event, at)}
            onClick={() => onChange(o.value)}>
            {value === o.value && (
              <motion.span layoutId="seg-pill" className="f-seg__pill"
                           transition={spring.indicator} />
            )}
            <span className="f-seg__words">{o.label}{o.count != null ? <span className="f-seg__count">{o.count}</span> : null}</span>
          </button>
        ))}
      </div>
    </LayoutGroup>
  );
}
