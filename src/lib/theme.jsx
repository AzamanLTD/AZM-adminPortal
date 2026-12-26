import {
  createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState,
} from 'react';
import {
  defaultLook, deriveLook, matchesPreset, normalizeComfort, normalizeLook,
} from '@/lib/look/looks';
import {
  clearStoredLook, readComfort, readStoredLook, writeComfort, writeStoredLook,
} from '@/lib/look/store';

const ThemeCtx = createContext(null);

/** The admin portal is one house: one look, kept per device. */
const KEY = 'admin';

const DARK_QUERY = '(prefers-color-scheme: dark)';
const deviceIsDark = () => {
  try { return !!window.matchMedia?.(DARK_QUERY).matches; } catch { return false; }
};

/** Puts a derived look on the document: variables, attributes, the dark class. */
export function applyLook(root, derived, { dark, motion }) {
  root.classList.toggle('dark', dark);
  Object.entries(derived.vars).forEach(([name, value]) => root.style.setProperty(name, String(value)));
  Object.entries(derived.attrs).forEach(([name, value]) => root.setAttribute(name, String(value)));
  root.setAttribute('data-motion', motion);
  // The phone's own bar over the page, in the colour of the header under it.
  const paper = getComputedStyle(root).getPropertyValue('--surface').trim();
  if (paper) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', paper);
}

const kept = () => {
  const fallback = defaultLook();
  const stored = readStoredLook(KEY);
  return { look: stored ? normalizeLook(stored, fallback) : fallback, fallback, own: !!stored };
};

/**
 * The portal's look and the person's comfort, applied to the document.
 * Mounted above the router so the sign-in page is dressed too.
 */
export function ThemeProvider({ children }) {
  const [held, setHeld] = useState(kept);
  const [trying, setTrying] = useState(null);
  const [comfort, setComfortState] = useState(readComfort);
  const [deviceDark, setDeviceDark] = useState(deviceIsDark);

  useEffect(() => {
    let media;
    try { media = window.matchMedia?.(DARK_QUERY); } catch { media = null; }
    if (!media?.addEventListener) return undefined;
    const onChange = (e) => setDeviceDark(e.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const dark = comfort.mode === 'dark' || (comfort.mode === 'auto' && deviceDark);
  const shown = trying || held.look;
  const derived = useMemo(() => deriveLook(shown, dark), [shown, dark]);

  useLayoutEffect(() => {
    applyLook(document.documentElement, derived, { dark, motion: comfort.motion });
  }, [derived, dark, comfort.motion]);

  const setLook = useCallback((patch) => {
    setTrying(null);
    setHeld((h) => {
      // A look keeps a preset's name only while it is exactly that preset.
      const next = normalizeLook({ ...h.look, ...patch }, h.fallback);
      const look = matchesPreset(next) ? next : { ...next, preset: null };
      writeStoredLook(KEY, look);
      return { ...h, look, own: true };
    });
  }, []);

  const resetLook = useCallback(() => {
    setTrying(null);
    setHeld((h) => {
      clearStoredLook(KEY);
      return { ...h, look: h.fallback, own: false };
    });
  }, []);

  /** Show a look without keeping it (a preset under the mouse). `null` puts the kept one back. */
  const tryLook = useCallback((look) => {
    setTrying(look ? normalizeLook(look, held.fallback) : null);
  }, [held.fallback]);

  const setComfort = useCallback((patch) => {
    setComfortState((c) => {
      const next = normalizeComfort({ ...c, ...patch });
      writeComfort(next);
      return next;
    });
  }, []);

  const toggle = useCallback(() => setComfort({ mode: dark ? 'light' : 'dark' }), [dark, setComfort]);
  const setVertical = useCallback(() => {}, []);

  const value = useMemo(() => ({
    theme: dark ? 'dark' : 'light',
    toggle,
    setVertical,
    look: held.look,
    isOwnLook: held.own,
    setLook,
    resetLook,
    tryLook,
    report: derived.report,
    comfort,
    setComfort,
  }), [dark, toggle, setVertical, held.look, held.own, setLook, resetLook, tryLook, derived.report, comfort, setComfort]);

  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

// A component drawn without the provider still gets a working answer: the
// document's own class, and switches that do nothing.
const noop = () => {};
const BARE = {
  toggle: noop, setVertical: noop, setLook: noop, resetLook: noop, tryLook: noop, setComfort: noop,
  look: defaultLook(), isOwnLook: false, report: deriveLook(defaultLook(), false).report,
  comfort: normalizeComfort(null),
};

export function useTheme() {
  const ctx = useContext(ThemeCtx);
  if (ctx) return ctx;
  const dark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  return { ...BARE, theme: dark ? 'dark' : 'light' };
}
