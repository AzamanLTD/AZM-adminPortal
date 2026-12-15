/**
 * The head of the control room: a forge drawn from code (an anvil, a hammer
 * and a few sparks, in the portal's own accent and ink: two tones, no glow),
 * and one plain sentence about the queues, true to what was read:
 *
 *   counting      the reads are still arriving
 *   clear         every queue was read and every one is empty
 *   waiting       some queues have people waiting ("at least" when one was not checked)
 *   unchecked     nothing is waiting in what could be read, but some could not be
 *
 * Decoration only: the picture is hidden from screen readers. Full lets the
 * sparks rise slowly; Lite and Still draw it at rest (data-tier; reduced
 * motion is Still).
 */
import { count } from '@/lib/readers/ops';

/** The sentence for a needsNow() summary. */
export function forgeLine(summary) {
  if (!summary) return { kind: 'counting', text: 'Counting the queues' };
  const { waiting, unchecked, loading, allClear, total, partial } = summary;
  if (waiting.length > 0) {
    return { kind: 'waiting', text: `${partial ? 'At least ' : ''}${count(total)} waiting across ${waiting.length} queue${waiting.length === 1 ? '' : 's'}` };
  }
  if (loading) return { kind: 'counting', text: 'Counting the queues' };
  if (allClear) return { kind: 'clear', text: 'Every queue is clear' };
  if (unchecked.length > 0) return { kind: 'unchecked', text: 'Nothing waiting in what could be read; some queues could not be checked' };
  return { kind: 'counting', text: 'Counting the queues' };
}

function Forge() {
  return (
    <svg className="fh-art" viewBox="0 0 220 120" aria-hidden focusable="false" role="presentation">
      <ellipse cx="110" cy="108" rx="72" ry="5" fill="var(--accent-soft)" />
      <path className="fh-spark fh-spark--0" d="M96 52l-5-12" stroke="var(--accent-ink)" strokeWidth="2.5" strokeLinecap="round" />
      <path className="fh-spark fh-spark--1" d="M112 48l1-15" stroke="var(--accent-ink)" strokeWidth="2.5" strokeLinecap="round" />
      <path className="fh-spark fh-spark--2" d="M126 53l8-10" stroke="var(--accent-ink)" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M56 62h92c8 0 14 6 20 6v8c-8 0-12 4-24 4h-12l6 12v8H78v-8l8-12H66c-8 0-14-6-14-14z" fill="var(--accent)" />
      <rect x="52" y="58" width="112" height="9" rx="4.5" fill="var(--accent-ink)" />
      <g className="fh-hammer">
        <path d="M150 20l26 26" stroke="var(--text-3)" strokeWidth="4" strokeLinecap="round" />
        <rect x="136" y="8" width="30" height="16" rx="4" transform="rotate(45 151 16)" fill="var(--accent-ink)" />
      </g>
    </svg>
  );
}

/**
 * @param {{ summary: ReturnType<typeof import('@/lib/overview').needsNow> | null, tier: 'full'|'lite'|'still' }} props
 */
export default function ForgeHero({ summary, tier }) {
  const line = forgeLine(summary);
  return (
    <section className="fh" data-testid="forge-hero" data-tier={tier} aria-label="Control room">
      <div className="fh__text">
        <span className="fh__kicker"><i aria-hidden />Control room</span>
        <p className="fh__line" data-kind={line.kind} data-testid="forge-line">{line.text}</p>
      </div>
      <Forge />
    </section>
  );
}
