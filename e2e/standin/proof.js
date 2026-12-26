// "Is it really you?" as the server asks it (middleware/requireAdminProof):
// `careful` puts the question before the grave acts of any stand-in's routes.
//   ?ways=code | password | google   how this account can answer (password)
// The password is "azaman" and the code 123456.
const GRAVE = [
  /^\/api\/admin\/users\/[^/]+\/(ban|role|credit|risk-tier)$/, /^\/api\/admin\/team\/(roles|numbers)$/, /^\/api\/admin\/support-people$/,
  /^\/api\/admin\/kyc\/approve$/, /^\/api\/admin\/business-kyb\/[^/]+\/approve$/, /^\/api\/admin\/shop-accounts\/.+\/approve$/,
  /^\/api\/admin\/withdrawals\/[^/]+\/approve$/, /^\/api\/admin\/businesses\/[^/]+\/(suspend|unsuspend|testing)$/, /^\/api\/admin\/settings$/,
];
const say = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** @param {typeof fetch} answer @param {string[]} ways */
export const careful = (answer, ways) => async (input, init = {}) => {
  const path = String(typeof input === 'string' ? input : input.url).replace(/^https?:\/\/[^/]+/, '').split('?')[0];
  const method = (init.method || 'GET').toUpperCase();
  if (method === 'POST' && path === '/api/auth/admin-session/proof') {
    const { password, totpToken } = JSON.parse(init.body || '{}');
    if (password === 'azaman' || totpToken === '123456') return say(200, { success: true, proof: 'yes', until: new Date(Date.now() + 15 * 60_000).toISOString() });
    return say(401, { success: false, code: 'PASSWORD_INVALID', message: totpToken ? 'That authenticator code is not right.' : 'That password is not right.', ways });
  }
  if (method !== 'GET' && GRAVE.some((g) => g.test(path)) && new Headers(init.headers).get('X-Admin-Proof') !== 'yes') {
    return say(403, { success: false, code: 'ADMIN_PROOF_REQUIRED', message: 'Confirm it is you first. Nothing was changed.', ways });
  }
  return answer(input, init);
};
