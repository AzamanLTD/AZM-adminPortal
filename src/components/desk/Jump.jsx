/**
 * Jump: Ctrl K (or the search button), type a page's name, go.
 *
 * What is typed also finds people: a name, an Azaman ID, an email, a phone, or
 * a number read off somebody's screen (lib/people.js). They stand first, and
 * open everything under them.
 *
 * It lists exactly the pages this person's menu lists, by the same rules, so
 * it can never offer a page they may not open. A page they are refused stays
 * in the list, switched off, as it does in the menu.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Command } from 'cmdk';
import { Moon, Palette, Search, Sun } from '@/components/icons';

import { useCommandPalette } from '@/lib/command';
import { useTheme } from '@/lib/theme';
import { useRights } from '@/components/compliance/useRights';
import { Face } from '@/components/rows/Rows';
import { alsoKnown, foundBy } from '@/components/people/Found';
import { personPath, usePeopleFound } from '@/lib/people';
import { AnimatePresence, m } from './motion';

/**
 * @param {object} props
 * @param {Array<object>} props.nav   the menu, already cut to what this person may see
 * @param {(to: string) => (string|null)} [props.refusal]  why a listed page cannot be opened, or null
 * @param {string} [props.appearanceTo]
 */
export function Jump({ nav, refusal, appearanceTo = '/settings/appearance' }) {
  const palette = useCommandPalette();
  const navigate = useNavigate();
  const { theme, toggle } = useTheme();
  const open = !!palette?.isOpen;
  const close = () => palette?.setOpen(false);
  const go = (to) => { close(); navigate(to); };

  const rights = useRights();
  const full = rights.can('users.view');
  const [typed, setTyped] = useState('');
  const [words, setWords] = useState('');
  useEffect(() => { if (!open) setTyped(''); }, [open]);
  // Asked for once the typing rests, not at every letter.
  useEffect(() => { const t = setTimeout(() => setWords(typed.trim()), typed ? 220 : 0); return () => clearTimeout(t); }, [typed]);
  const asked = usePeopleFound(words, { full, on: open && (full || rights.can('support.desk')) });
  const people = (words.length >= 2 && typed.trim().length >= 2 && asked.data) || [];

  return (
    <AnimatePresence>
      {open && (
        <>
          <m.div
            key="scrim"
            className="az-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={close}
          />
          <m.div
            key="panel"
            className="az-jump-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Jump to a page"
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          >
            <Command label="Jump to a page" loop onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
              <div className="az-jump-panel__ask">
                <Search size={17} />
                <Command.Input autoFocus value={typed} onValueChange={setTyped} placeholder="A page, a person, an Azaman ID, a bill number…" />
                <kbd className="i-kbd">Esc</kbd>
              </div>
              <Command.List>
                {people.length ? null : <Command.Empty>{asked.isFetching ? 'Looking…' : 'No page and nobody by that name.'}</Command.Empty>}
                {people.length ? (
                  <Command.Group heading="People" forceMount>
                    {people.slice(0, 6).map((p) => (
                      <Command.Item key={p.id} value={`person ${p.id}`} forceMount onSelect={() => go(personPath(p.id, full))}>
                        <Face name={p.displayName || p.username} src={p.picture} />
                        <span className="pf__words"><span className="pf__name">{p.name}</span><span className="pf__also">{[foundBy(p.by), alsoKnown(p)].filter(Boolean).join(' · ')}</span></span>
                      </Command.Item>
                    ))}
                  </Command.Group>
                ) : null}
                {nav.map((domain) => (
                  <Command.Group key={domain.id} heading={domain.label}>
                    {domain.groups.flatMap((group) => group.items).map((item) => {
                      const off = !!(refusal && refusal(item.to));
                      return (
                        <Command.Item
                          key={item.to}
                          value={`${item.label} ${domain.label} ${item.to}`}
                          disabled={off}
                          onSelect={() => go(item.to)}
                        >
                          <span className="az-jump-panel__icon"><item.icon size={15} /></span>
                          {item.label}
                          {off && <span className="az-jump-panel__note">Not available to you here</span>}
                        </Command.Item>
                      );
                    })}
                  </Command.Group>
                ))}
                <Command.Group heading="Look">
                  <Command.Item value="appearance look theme colour color" onSelect={() => go(appearanceTo)}>
                    <span className="az-jump-panel__icon"><Palette size={15} /></span>
                    Appearance
                  </Command.Item>
                  <Command.Item value="dark light mode" onSelect={() => { close(); toggle(); }}>
                    <span className="az-jump-panel__icon">{theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}</span>
                    {theme === 'dark' ? 'Switch to light' : 'Switch to dark'}
                  </Command.Item>
                </Command.Group>
              </Command.List>
            </Command>
          </m.div>
        </>
      )}
    </AnimatePresence>
  );
}
