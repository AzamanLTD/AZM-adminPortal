// src/lib/readers/platformDays.js
// =============================================================================
// Reads the platform day by day (GET /api/admin/platform-days?days=): people who
// joined, businesses that joined, and what was ordered in each vertical.
//
// Null for an answer it does not recognise, or whose days do not match its
// lists, so the board shows a failure and never a 0 in its place.
// =============================================================================

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const count = (v) => (Number.isInteger(v) && v >= 0 ? v : null);

export function readPlatformDays(body) {
  if (!isObj(body) || !Array.isArray(body.days) || !body.days.length) return null;
  const { days } = body;
  if (!days.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))) return null;
  const line = (v) => (Array.isArray(v) && v.length === days.length && v.every((n) => count(n) !== null) ? v : null);
  const people = isObj(body.people) ? body.people : {};
  const businesses = isObj(body.businesses) ? body.businesses : {};
  const orders = isObj(body.orders) ? body.orders : {};
  if (!line(people.joined) || !line(businesses.joined) || !line(orders.byDay) || !Array.isArray(orders.byVertical)) return null;
  const byVertical = {};
  for (const v of orders.byVertical) {
    if (!isObj(v) || typeof v.vertical !== 'string' || !line(v.byDay)) return null;
    byVertical[v.vertical.toLowerCase()] = v.byDay;
  }
  return {
    days,
    people: { total: count(people.total), seenToday: count(people.seenToday), seenThisWeek: count(people.seenThisWeek), joined: people.joined },
    businesses: { total: count(businesses.total), verified: count(businesses.verified), joined: businesses.joined },
    orders: { byDay: orders.byDay, byVertical },
  };
}
