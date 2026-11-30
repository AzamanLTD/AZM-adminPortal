/**
 * The desk, as the admin portal fills it in: this portal's menu, and the card
 * behind its mark.
 */
import { useCallback, useMemo } from 'react';
import { NavLink } from 'react-router-dom';
import { Palette, Settings, Users } from 'lucide-react';

import { resolveNav } from '@/lib/nav';
import { pageRefusal } from '@/lib/rights';
import { Desk } from './Desk';
import { Jump } from './Jump';

function AdminCard({ user }) {
  const name = user?.fullName || user?.name || user?.username || user?.email || 'Operator';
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
        <NavLink to="/config" className="az-biz__link"><Settings size={14} /> System config</NavLink>
        <NavLink to="/control-plane/workforce" className="az-biz__link"><Users size={14} /> Staff and access</NavLink>
        <NavLink to="/appearance" className="az-biz__link"><Palette size={14} /> Appearance</NavLink>
      </div>
    </div>
  );
}

/**
 * @param {object} props
 * @param {Record<string, number|string|undefined>} props.counts   what is waiting, by the menu's count keys (absent when not known)
 * @param {object} props.user
 * @param {() => void} props.onLogout
 * @param {(location: object) => import('react').ReactNode} props.renderPage
 */
export function AdminDesk({ counts, user, onLogout, renderPage }) {
  const nav = useMemo(() => resolveNav({ counts }), [counts]);
  // A page the admin's role cannot read stays in the menu, switched off, with
  // the reason (from the rights the server sent; lib/rights).
  const refusal = useCallback((/** @type {string} */ to) => pageRefusal(user, to), [user]);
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
        onLogout={onLogout}
        appearanceTo="/appearance"
        settingsTo="/config"
        alertsTo="/notifications"
        scope={`admin:${user?.id ?? 'me'}`}
        renderPage={renderPage}
      />
      <Jump nav={nav} refusal={refusal} appearanceTo="/appearance" />
    </>
  );
}
