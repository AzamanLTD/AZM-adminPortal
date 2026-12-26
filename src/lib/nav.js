/**
 * The admin portal's map: the one list every bar is drawn from.
 *
 * Three levels, each with one bar of its own:
 *
 *   category   the bar at the bottom (Home, Operations, Compliance, Money,
 *              Merchants). Settings is a category too, opened from the
 *              account menu.
 *   section    the bar along the top: the parts of a category.
 *   view       the bar at the side: the pages of a section, when it has more
 *              than one.
 *
 * In code a category is a "domain", its sections are its "groups" and their
 * pages are "items": the same shape the jump palette and the page registry
 * (components/desk/pages.js) read.
 *
 * `count` names the queue whose count is the page's badge (lib/readers/
 * queueCounts.js). Which pages an admin's role may read is not decided here:
 * every page is listed for every admin, and one the role cannot read is
 * switched off in its bar, with the reason (lib/rights.js pageRefusal). The
 * admin portal hides nothing from a role.
 *
 * `cryptoOnly` marks a page that is only about USDC and crypto. While USDC is
 * out of the portal (lib/cryptoScope) it is on no bar and not in the jump
 * palette, with one exception: a page whose queue has something waiting comes
 * back until it is dealt with, so held money never vanishes from the menu.
 */

import {
  Activity, Banknote, Bell, Bot, Building2, CalendarClock, Database, FileCheck, Flag, FlaskConical,
  Gauge, Gift, House, Landmark, Layers, LayoutDashboard, Lock, MapPin, MessageSquare, Network, Palette,
  Percent, PiggyBank, QrCode, Scale, ScrollText, Server, Settings, ShieldCheck,
  Siren, SlidersHorizontal, Store, Swords, TrendingUp, UserCheck, UserCog, Users,
  Timer, HandCoins, Hourglass, UserX, Wallet, Workflow, Smartphone, ScanSearch,
} from '@/components/icons';
import { usdcOn } from '@/lib/cryptoScope';

export const DOMAINS = [
  {
    id: 'home', label: 'Home', icon: House, verticals: null,
    groups: [
      { id: 'today', label: 'Today', icon: LayoutDashboard, items: [
        { to: '/', label: 'Overview', icon: LayoutDashboard },
      ] },
      { id: 'system', label: 'System', icon: Activity, items: [
        { to: '/system', label: 'System', icon: Activity },
      ] },
      { id: 'executive', label: 'Executive view', icon: Gauge, items: [
        { to: '/control-plane/executive', label: 'Executive view', icon: Gauge },
      ] },
      { id: 'notifications', label: 'Notifications', icon: Bell, items: [
        { to: '/notifications', label: 'Notifications', icon: Bell },
      ] },
    ],
  },
  {
    id: 'operations', label: 'Operations', icon: Workflow, verticals: null,
    groups: [
      { id: 'disputes', label: 'Disputes', icon: Scale, items: [
        { to: '/war-room', label: 'War room', icon: Swords, count: 'disputes', cryptoOnly: true },
        { to: '/escrow-disputes', label: 'Escrow disputes', icon: Lock, count: 'escrow_disputes' },
      ] },
      { id: 'susu', label: 'Susu', icon: PiggyBank, items: [
        { to: '/susu', label: 'Groups', icon: Users },
        { to: '/susu-incidents', label: 'Incidents', icon: Siren },
      ] },
      // Listed once the server has answered for it (resolveNav).
      { id: 'support', label: 'Support', icon: MessageSquare, items: [
        { to: '/support', label: 'Conversations', icon: MessageSquare, count: 'support' },
        { to: '/support/people', label: 'Support people', icon: CalendarClock },
      ] },
      { id: 'control-plane', label: 'Control plane', icon: Network, items: [
        { to: '/control-plane', label: 'Control plane', icon: Network },
      ] },
      { id: 'ai-ops', label: 'AI operations', icon: Bot, items: [
        { to: '/ai-ops', label: 'AI operations', icon: Bot },
      ] },
    ],
  },
  {
    id: 'compliance', label: 'Compliance', icon: ShieldCheck, verticals: null,
    groups: [
      { id: 'business-kyb', label: 'Business verification', icon: FileCheck, items: [
        { to: '/business-kyb', label: 'Business verification', icon: FileCheck, count: 'biz_kyb' },
      ] },
      { id: 'users', label: 'Users and KYC', icon: UserCheck, items: [
        { to: '/users', label: 'Users and KYC', icon: UserCheck, count: 'kyc' },
        { to: '/account-deletions', label: 'Account deletions', icon: UserX, count: 'deletions' },
      ] },
      { id: 'reports', label: 'Reports', icon: Flag, items: [
        { to: '/reports', label: 'Reports', icon: Flag, count: 'reports' },
      ] },
      { id: 'residency', label: 'Residency', icon: MapPin, items: [
        { to: '/residency-queue', label: 'Residency', icon: MapPin },
      ] },
    ],
  },
  {
    id: 'money', label: 'Money', icon: Wallet, verticals: null,
    groups: [
      { id: 'paid-direct', label: 'Paid to businesses', icon: HandCoins, items: [
        { to: '/paid-direct', label: 'Paid to businesses', icon: HandCoins, count: 'paid_direct' },
      ] },
      { id: 'revenue', label: 'Revenue', icon: TrendingUp, items: [
        { to: '/profits', label: 'Revenue', icon: TrendingUp },
      ] },
      { id: 'withdrawals', label: 'Withdrawals', icon: Banknote, items: [
        { to: '/withdrawals', label: 'Withdrawals', icon: Banknote, count: 'withdrawals' },
        { to: '/money-checks', label: 'Money checks', icon: ScanSearch },
      ] },
      { id: 'pools', label: 'Pools', icon: Database, items: [
        { to: '/pools', label: 'Pools', icon: Database },
      ] },
      { id: 'fees', label: 'Fees', icon: Percent, items: [
        { to: '/fee-lab', label: 'Fee lab', icon: FlaskConical },
        { to: '/fee-engine', label: 'Fee engine', icon: SlidersHorizontal, cryptoOnly: true },
        { to: '/fee-profiles', label: 'Fee profiles', icon: Layers, cryptoOnly: true },
      ] },
      { id: 'rules', label: 'Rules', icon: Landmark, items: [
        { to: '/money-settings', label: 'Money settings', icon: Landmark },
        { to: '/smart-escrow', label: 'Smart escrow', icon: ShieldCheck },
        { to: '/ride-timings', label: 'Ride payouts', icon: Timer },
        { to: '/expiry-windows', label: 'Holds and limits', icon: Hourglass },
      ] },
    ],
  },
  {
    id: 'merchants', label: 'Merchants', icon: Building2, verticals: null,
    groups: [
      // A business's own page (/businesses/:bizId) belongs to Businesses.
      { id: 'businesses', label: 'Businesses', icon: Building2, items: [
        { to: '/businesses', label: 'Businesses', icon: Building2 },
      ] },
      { id: 'storefronts', label: 'Storefronts', icon: Store, items: [
        { to: '/storefronts', label: 'Storefronts', icon: Store },
      ] },
      { id: 'store-rewards', label: 'Store rewards', icon: Gift, items: [
        { to: '/store-rewards', label: 'Store rewards', icon: Gift },
      ] },
      { id: 'qr', label: 'QR codes', icon: QrCode, items: [
        { to: '/qr-forge', label: 'QR codes', icon: QrCode },
      ] },
    ],
  },
  {
    // Not in the bottom bar: opened from the account menu.
    id: 'settings', label: 'Settings', icon: Settings, verticals: null, bar: false,
    groups: [
      { id: 'platform', label: 'Platform', icon: Server, items: [
        { to: '/config', label: 'System config', icon: Settings },
        { to: '/audit-log', label: 'Audit log', icon: ScrollText },
        { to: '/launch', label: 'Launch and features', icon: Smartphone },
      ] },
      { id: 'team', label: 'Team', icon: UserCog, items: [
        { to: '/control-plane/workforce', label: 'Staff and access', icon: UserCog },
      ] },
      { id: 'look', label: 'Look', icon: Palette, items: [
        { to: '/appearance', label: 'Appearance', icon: Palette },
      ] },
    ],
  },
];

/** Whether a queue's count says something is waiting (a number above 0, or "50+"). */
const waiting = (/** @type {number|string|undefined} */ n) => parseInt(String(n ?? ''), 10) > 0;

/**
 * The map, with each page's badge: the count of its queue, when known.
 * Every admin sees every page; the desk switches off the ones a role cannot
 * read (lib/rights.js), with the reason. A crypto-only page is left out while
 * USDC is out of the portal, unless its own queue has something waiting.
 * The support desk is listed only when `support` says this server has it.
 * @param {{ counts?: Record<string, number|string|undefined>, support?: boolean }} [opts]
 */
export function resolveNav({ counts = {}, support = false } = {}) {
  const usdc = usdcOn();
  const shown = (/** @type {any} */ i) => usdc || !i.cryptoOnly || (i.count && waiting(counts[i.count]));
  return DOMAINS.map((d) => ({
    ...d,
    groups: d.groups.filter((g) => support || g.id !== 'support').map((g) => ({
      ...g,
      items: g.items.filter(shown).map((i) => ({ ...i, badge: i.count ? counts[i.count] : undefined })),
    })).filter((g) => g.items.length > 0),
  }));
}

const tidy = (path) => (path.length > 1 ? path.replace(/\/+$/, '') : path) || '/';
const within = (path, to) => path === to || (to !== '/' && path.startsWith(`${to}/`));

/**
 * Where an address is on the map: its category, its section and the page.
 * The longest page address it starts with wins, so /control-plane/executive
 * is the Executive view and not the Control plane, and /businesses/BIZ-1 is
 * Businesses. Null when the address is on no bar.
 *
 * @param {Array<any>} nav   a resolved map (resolveNav)
 * @param {string} pathname
 */
export function locate(nav, pathname) {
  const path = tidy(String(pathname || '/').split(/[?#]/)[0]);
  let best = null;
  nav.forEach((category) => category.groups.forEach((section) => section.items.forEach((item) => {
    if (within(path, item.to) && (!best || item.to.length > best.item.to.length)) best = { category, section, item };
  })));
  return best;
}

/** The categories the bottom bar shows (Settings opens from the account menu). */
export const barCategories = (nav) => nav.filter((d) => d.bar !== false);

/** Where a section opens: its first page this person may open. */
export function sectionHref(section, refusal) {
  const open = section.items.find((i) => !refusal?.(i.to));
  return open ? open.to : null;
}

/**
 * Where each category was left, after the address moved to `here`: the
 * category in use remembers its page, unless that page is refused.
 * @param {Record<string, string>} lastIn
 * @param {{ category: { id: string }, item: { to: string } } | null} here
 * @param {string} at   the address, with its query
 * @param {(to: string) => (string|null)} [refusal]
 * @returns {Record<string, string>}
 */
export function leftAt(lastIn, here, at, refusal) {
  if (!here || refusal?.(here.item.to)) return lastIn;
  return lastIn[here.category.id] === at ? lastIn : { ...lastIn, [here.category.id]: at };
}
