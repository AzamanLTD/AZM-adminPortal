// Small pieces the system pages share (Susu groups, Susu incidents, AI
// operations, QR codes, System config, Audit log, Staff and access, Control
// plane and its Executive view). Nothing else imports this folder.
import { useCallback, useState } from 'react';
import { ShieldOff } from 'lucide-react';
import api from '@/lib/api';
import { readSusuList, refusalOf } from '@/lib/readers/system';

/**
 * The head of a section of a page.
 * @param {{ title: import('react').ReactNode, lede?: import('react').ReactNode, actions?: import('react').ReactNode, id?: string }} props
 */
export function SectionHead({ title, lede, actions, id }) {
  return (
    <div className="i-section__head">
      <div>
        <h2 className="i-h2" id={id}>{title}</h2>
        {lede && <p className="i-section__lede">{lede}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** @param {string|null|undefined} d */
export function fmtDate(d) {
  if (!d) return '—';
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? '—' : t.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** @param {string|null|undefined} d */
export function fmtDateTime(d) {
  if (!d) return '—';
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? '—' : t.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** A count the server capped: 100 rows back may mean more exist. @param {number} n @param {number} cap */
export function capped(n, cap) {
  return n >= cap ? `${cap}+` : n.toLocaleString();
}

/** Enums whose words are not their parts said one by one. */
const SAID = {
  FROZEN_DISPUTE: 'Frozen in a dispute',
  MTN_MOMO: 'MTN MoMo',
  WITHDRAWAL_FIAT: 'Cash withdrawal',
  SMARTESCROW: 'Smart escrow',
  SAVINGSGOAL: 'Savings goal',
};
/** Parts of an enum that stay in capitals when said: KYC_PENDING → KYC pending. */
const CAPITALS = new Set(['ai', 'api', 'azm', 'ghs', 'id', 'ip', 'kyb', 'kyc', 'mtn', 'otp', 'p2p', 'qr', 'sms', 'usd', 'usdc']);

/**
 * A word from an enum, for people: SUPER_ADMIN → Super admin, KYC_PENDING →
 * KYC pending, FROZEN_DISPUTE → Frozen in a dispute.
 * @param {string|null|undefined} v
 */
export function words(v) {
  if (!v) return '—';
  const raw = String(v);
  if (SAID[raw]) return SAID[raw];
  const s = raw.replace(/_/g, ' ').toLowerCase().split(' ').map((w) => (CAPITALS.has(w) ? w.toUpperCase() : w)).join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Refusals the server has given on this page, by action. Once the server
 * says no to an action (403), the page stops offering it and says why.
 */
export function useRefusals() {
  const [refused, setRefused] = useState(/** @type {Record<string, string>} */ ({}));
  const note = useCallback(/** @param {string} key @param {unknown} error */ (key, error) => {
    const r = refusalOf(error);
    if (r && r.status === 403) setRefused((m) => ({ ...m, [key]: r.message }));
  }, []);
  return { refused, note };
}

/**
 * The server's refusal, said in place of the action it refused.
 * @param {{ message: string }} props
 */
export function Refused({ message }) {
  return (
    <div className="i-failed i-failed--inline" role="status">
      <ShieldOff size={15} style={{ flex: 'none' }} />
      <span style={{ flex: 1, minWidth: 0 }}>The server refused this for your account: {message}</span>
    </div>
  );
}

/**
 * The frozen Susu groups, shared by Susu Groups and Susu Incidents (one
 * request, one cache entry). GET /api/admin/susu?status=FROZEN_DISPUTE&take=100.
 */
export const FROZEN_CAP = 100;
export const frozenSusuQuery = {
  queryKey: ['admin', 'susu', 'frozen', FROZEN_CAP],
  queryFn: async () => {
    const rows = readSusuList(await api.susuAdmin.page({ status: 'FROZEN_DISPUTE', take: FROZEN_CAP }));
    if (!rows) throw new Error('The server sent a list of frozen groups this page could not read.');
    return rows;
  },
  refetchInterval: 30_000,
};

/** The error to show for a failed query: the server's words, or ours. @param {unknown} e @param {string} fallback */
export function failMessage(e, fallback) {
  return e instanceof Error && e.message ? e.message : fallback;
}
