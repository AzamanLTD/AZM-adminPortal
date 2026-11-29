/**
 * The pages that can lie on the desk.
 *
 * Built from the one navigation list (src/lib/nav.js), so a page added there
 * is a page here. An address belongs to the page whose own address it starts
 * with: /businesses/BIZ-1 is the Businesses page, and opening it does not
 * open a second sheet.
 */
import { Gauge, Network } from 'lucide-react';
import { DOMAINS } from '@/lib/nav';

/** Pages the menu does not list but the portal has. */
const UNLISTED = [
  { to: '/control-plane', label: 'Control Plane', icon: Network, area: 'workforce' },
  { to: '/control-plane/executive', label: 'Executive view', icon: Gauge, area: 'workforce' },
];

/** What a sheet is called when the menu's word reads oddly on a tab. */
const TAB_LABEL = { '/': 'Home' };

function build() {
  const pages = [];
  const add = (item, domain) => {
    if (pages.some((p) => p.key === item.to)) return;
    pages.push({
      key: item.to,
      label: TAB_LABEL[item.to] || item.label,
      icon: item.icon,
      area: domain.id,
      areaLabel: domain.label,
    });
  };
  DOMAINS.forEach((domain) => domain.groups.forEach((group) => group.items.forEach((item) => add(item, domain))));
  UNLISTED.forEach((item) => add(item, DOMAINS.find((d) => d.id === item.area) || DOMAINS[0]));
  return pages;
}

const PAGES = build();
const BY_KEY = Object.fromEntries(PAGES.map((p) => [p.key, p]));

const tidy = (pathname) => (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname) || '/';

/** The page an address belongs to, or null when the portal has no such page. */
export function pageFor(pathname) {
  const path = tidy(String(pathname || '/'));
  let best = null;
  PAGES.forEach((page) => {
    const within = path === page.key || (page.key !== '/' && path.startsWith(`${page.key}/`));
    if (within && (!best || page.key.length > best.key.length)) best = page;
  });
  return best;
}

export const pageByKey = (key) => BY_KEY[key] || null;

/** What to write after a sheet's name when it is showing something inside the page. */
export function crumbFor(page, pathname) {
  const path = tidy(String(pathname || '/'));
  if (!page || path === page.key) return null;
  const rest = path.slice(page.key.length).replace(/^\//, '');
  if (!rest) return null;
  const last = decodeURIComponent(rest.split('/').pop() || '');
  // A record's id is long and means nothing to read: show its tail.
  return last.length > 12 ? `…${last.slice(-6)}` : last;
}

export const ALL_PAGES = PAGES;
