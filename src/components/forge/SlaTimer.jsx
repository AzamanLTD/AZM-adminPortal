// src/components/forge/SlaTimer.jsx
// Shared SLA timer — single 30s interval for all rows, not one per row.
import { useState, useEffect, useRef } from 'react';
import { Clock } from '@/components/icons';
import { getSLA } from '@/lib/disputes';

const SLA_STYLES = {
  normal: { words: 'text-ink-2 font-medium' },
  warning: { words: 'font-semibold' },
  critical: { words: 'font-bold' },
};

// Single shared interval — all SlaTimer instances subscribe to one tick
let sharedTick = 0;
const subscribers = new Set();
let intervalId = null;

function ensureInterval() {
  if (intervalId) return;
  intervalId = setInterval(() => {
    sharedTick++;
    subscribers.forEach(fn => fn(sharedTick));
  }, 30000);
}

function stopInterval() {
  if (intervalId && subscribers.size === 0) {
    clearInterval(intervalId);
    intervalId = null;
  }
}

export function SlaTimer({ createdAt }) {
  const [, setTick] = useState(0);
  const fnRef = useRef(() => setTick(t => t + 1));

  useEffect(() => {
    // Use the stable ref for subscription
    const fn = fnRef.current;
    subscribers.add(fn);
    ensureInterval();
    return () => {
      subscribers.delete(fn);
      stopInterval();
    };
  }, []);

  const sla = getSLA(createdAt);
  const style = SLA_STYLES[sla.level] || SLA_STYLES.normal;

  return (
    <span className={`inline-flex items-center gap-1.5 text-sm ${style.words}`}>
      <Clock size={14} strokeWidth={1.75} />
      {sla.label}
    </span>
  );
}

export default SlaTimer;
