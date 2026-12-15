import { useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme';
import { tierOfMotion } from '@/lib/look/looks';

const REDUCED = '(prefers-reduced-motion: reduce)';
const reduced = () => { try { return !!window.matchMedia?.(REDUCED)?.matches; } catch { return false; } };

/** The visual tier, 'full' | 'lite' | 'still': the person's movement choice, and Still whenever the device asks for reduced motion. */
export function tierFor(motion, reducedMotion) {
  return reducedMotion ? 'still' : tierOfMotion(motion);
}

export function useMotionTier() {
  const { comfort } = useTheme();
  const [asked, setAsked] = useState(reduced);
  useEffect(() => {
    let media;
    try { media = window.matchMedia?.(REDUCED); } catch { media = null; }
    if (!media?.addEventListener) return undefined;
    const on = (e) => setAsked(e.matches);
    media.addEventListener('change', on);
    return () => media.removeEventListener('change', on);
  }, []);
  return tierFor(comfort?.motion, asked);
}
