// Reads GET /api/admin/audit-log?action=UPDATE_SETTINGS rows for the Fee
// Engine's change history. Every settings change is logged with that action;
// `targetType` says where it came from and `changes` has one shape per origin:
//   GLOBAL_SETTINGS (this page, PUT /api/admin/settings): { field: { old, new } }
//   FEE_LAB (a Fee Lab publish): { reason, items: [{ key, old, new }] }
//   MONEY_SETTING (money settings): { key, new, reason, ... } (no old value)

export const SETTINGS_CHANGE_ACTION = 'UPDATE_SETTINGS';

/** @type {Record<string, string>} */
const ORIGINS = {
  GLOBAL_SETTINGS: 'Fee Engine',
  FEE_LAB: 'Fee Lab',
  MONEY_SETTING: 'Money settings',
};

const NOT_A_FIELD = new Set(['updatedBy', 'reason']);

/**
 * @typedef {{ key: string, old: unknown, new: unknown, direction: 'up' | 'down' | null }} SettingsChangeItem
 * @typedef {{ id: string, at: string | null, who: string, origin: string, reason: string | null, items: SettingsChangeItem[] }} SettingsChange
 */

/** @param {unknown} a @param {unknown} b @returns {'up' | 'down' | null} */
function direction(a, b) {
  const from = typeof a === 'number' || typeof a === 'string' ? Number(a) : NaN;
  const to = typeof b === 'number' || typeof b === 'string' ? Number(b) : NaN;
  if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) return null;
  return to > from ? 'up' : 'down';
}

/**
 * @param {any} log one audit-log row
 * @returns {SettingsChange}
 */
export function readSettingsChange(log) {
  const changes = log?.changes && typeof log.changes === 'object' ? log.changes : {};
  const targetType = String(log?.targetType || '');
  /** @type {SettingsChangeItem[]} */
  let items;
  if (targetType === 'FEE_LAB' || Array.isArray(changes.items)) {
    items = (Array.isArray(changes.items) ? changes.items : []).map((/** @type {any} */ it) => ({
      key: String(it?.key ?? '?'), old: it?.old, new: it?.new, direction: direction(it?.old, it?.new),
    }));
  } else if (targetType === 'MONEY_SETTING' || typeof changes.key === 'string') {
    items = [{ key: String(changes.key ?? log?.targetId ?? '?'), old: undefined, new: changes.new, direction: null }];
  } else {
    items = Object.entries(changes)
      .filter(([key]) => !NOT_A_FIELD.has(key))
      .map(([key, change]) => {
        const c = change && typeof change === 'object' ? /** @type {any} */ (change) : { new: change };
        const from = c.old ?? c.oldValue;
        const to = c.new ?? c.newValue;
        return { key, old: from, new: to, direction: direction(from, to) };
      });
  }
  return {
    id: String(log?.id ?? ''),
    at: log?.createdAt ? String(log.createdAt) : null,
    who: String(log?.adminName || 'Admin'),
    origin: ORIGINS[targetType] || 'Settings',
    reason: typeof changes.reason === 'string' && changes.reason ? changes.reason : null,
    items,
  };
}
