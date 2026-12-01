// e2e/real/lib/seedMarker.js
// The real-backend suite writes: it registers admins, gives them roles, enrols
// an authenticator, approves, rules and publishes. An address on this machine
// is not proof enough that the database behind it is a throwaway copy (a
// tunnel or a port-forward to a live database is also "localhost"). So before
// anything is written, the suite reads back, through the backend's own public
// route, a row that only e2e/real/seed-db.cjs writes, and refuses to run
// without it. Test infrastructure only.

/** Written by e2e/real/seed-db.cjs; keep the two in step. */
export const SEED_MARKER = Object.freeze({
  bizId: 'BIZ-779999999',
  businessName: 'Real E2E Seed marker: local database only',
});

/**
 * Whether GET /api/business/:bizId answered with the marker row.
 * @param {number} status @param {any} body
 */
export function isSeedMarker(status, body) {
  return status === 200
    && !!body && body.success === true
    && !!body.business
    && body.business.bizId === SEED_MARKER.bizId
    && body.business.businessName === SEED_MARKER.businessName;
}

/** @type {Map<string, Promise<void>>} */
const checked = new Map();

/**
 * Resolves when the backend at `baseUrl` serves the seed marker; throws (and
 * the suite stops) otherwise. Read once per backend per run.
 * @param {string} baseUrl
 * @param {typeof fetch} [fetchImpl]
 */
export function requireSeededDatabase(baseUrl, fetchImpl = fetch) {
  if (!checked.has(baseUrl)) {
    checked.set(baseUrl, (async () => {
      let status = 0;
      let body = null;
      try {
        const res = await fetchImpl(`${baseUrl}/api/business/${encodeURIComponent(SEED_MARKER.bizId)}`, { headers: { Accept: 'application/json' } });
        status = res.status;
        body = await res.json().catch(() => null);
      } catch (err) {
        throw new Error(`Refusing to run: the seed marker could not be read from ${baseUrl} (${/** @type {Error} */ (err).message}).`);
      }
      if (!isSeedMarker(status, body)) {
        throw new Error(
          `Refusing to run: the database behind ${baseUrl} does not carry the seed marker `
          + `(${SEED_MARKER.bizId}, "${SEED_MARKER.businessName}"). This suite writes; it runs only against a local `
          + 'copy seeded by e2e/real/seed-db.cjs.',
        );
      }
    })());
  }
  return /** @type {Promise<void>} */ (checked.get(baseUrl));
}
