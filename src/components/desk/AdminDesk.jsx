/**
 * The desk, as the admin portal fills it in: this portal's map, who may open
 * what (the rights the server sent), and the card behind its mark.
 */
import { useCallback, useMemo } from 'react';
import { NavLink } from 'react-router-dom';
import { Palette, Settings, UserCog } from '@/components/icons';

import { resolveNav } from '@/lib/nav';
import { pageRefusal } from '@/lib/rights';
import { Desk } from './Desk';
import { Jump } from './Jump';
import { whoIs } from './DeskTools';

export function AdminCard({ user }) {
  const { name } = whoIs(user);
  return (
    <div className="az-biz">
      <div className="az-biz__who">
        <span className="az-biz__mark">AZ</span>
        <div style={{ minWidth: 0 }}>
          <div className="az-biz__name">Azaman Admin</div>
          <div className="az-biz__meta"><span>Signed in as {name}</span></div>
        </div>
      </div>
      <div className="az-biz__links">
        <NavLink to="/config" className="az-biz__link"><Settings size={17} strokeWidth={1.75} /> System config</NavLink>
        <NavLink to="/control-plane/workforce" className="az-biz__link"><UserCog size={17} strokeWidth={1.75} /> Staff and access</NavLink>
        <NavLink to="/appearance" className="az-biz__link"><Palette size={17} strokeWidth={1.75} /> Appearance</NavLink>
      </div>
    </div>
  );
}

/**
 * @param {object} props
 * @param {Record<string, number|string|undefined>} props.counts   what is waiting, by the map's count keys (absent when not known)
 * @param {{ listed: boolean, refusal: string|null }} [props.support]   the support desk's place on the map (lib/support.hooks doorOf)
 * @param {object} props.user
 * @param {() => void} props.onLogout
 * @param {(location: object) => import('react').ReactNode} props.renderPage
 */
export function AdminDesk({ counts, support, user, onLogout, renderPage }) {
  const nav = useMemo(() => resolveNav({ counts, support: support?.listed }), [counts, support?.listed]);
  // A page the admin's role cannot read stays in its bar, switched off, with
  // the reason (from the rights the server sent; lib/rights).
  // The support desk is also open to people without an admin role that names
  // it, so whether it is refused is the server's word.
  const deskRefusal = support?.refusal || null;
  const refusal = useCallback((/** @type {string} */ to) => (/^\/support(\/|$)/.test(to) ? deskRefusal : pageRefusal(user, to)), [user, deskRefusal]);
  // A count this admin is refused is left off its spine by the count itself.
  const may = useCallback(() => true, []);
  return (
    <>
      <Desk
        nav={nav}
        refusal={refusal}
        may={may}
        brandName="Azaman Admin"
        brandShort="AZ"
        card={<AdminCard user={user} />}
        user={user}
        role="Admin"
        onLogout={onLogout}
        appearanceTo="/appearance"
        settingsLabel="Settings"
        scope={`admin:${user?.id ?? 'me'}`}
        renderPage={renderPage}
      />
      <Jump nav={nav} refusal={refusal} appearanceTo="/appearance" />
    </>
  );
}
