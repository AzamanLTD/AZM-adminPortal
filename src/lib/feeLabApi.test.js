import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A Fee Lab publish carries a second factor. It must never be resent: a
 * refused code is reported as refused (not as an expired session that logs
 * the admin out), and an expired session is renewed without resending the
 * factor.
 */
const fetchMock = vi.fn();
vi.stubGlobal('fetch', (...args) => fetchMock(...args));
const assign = vi.fn();
vi.stubGlobal('window', { location: { pathname: '/fee-lab', assign } });

const { feeLab } = await import('./api');
const { publishErrorCopy } = await import('./feeLabModel');

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, statusText: '', json: async () => body });
const body = { changes: [{ key: 'fee.escrow.pct', from: 50, to: 75 }], reason: 'Board review', totpToken: '123456' };
const calls = (suffix) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith(suffix)).length;

describe('publishing with a second factor', () => {
    beforeEach(() => { fetchMock.mockReset(); assign.mockReset(); });
    afterAll(() => vi.unstubAllGlobals());

    it('a wrong code is refused once, never resent, and nobody is logged out', async () => {
        fetchMock.mockResolvedValueOnce(reply(401, { success: false, message: 'Invalid 2FA token.' }));
        const err = await feeLab.publish(body).catch((e) => e);
        expect(err.code).toBe('FACTOR_REJECTED');
        expect(calls('/api/admin/fee-lab/publish')).toBe(1);
        expect(calls('/api/auth/admin-session')).toBe(0);
        expect(assign).not.toHaveBeenCalled();
        expect(publishErrorCopy(err)).toEqual(expect.objectContaining({ title: 'Not accepted', askFactor: true }));
    });

    it('"password needed" keeps its code', async () => {
        fetchMock.mockResolvedValueOnce(reply(401, { success: false, code: 'PASSWORD_REQUIRED', message: 'Password required to confirm this operation.' }));
        const err = await feeLab.publish(body).catch((e) => e);
        expect(err.code).toBe('PASSWORD_REQUIRED');
        expect(calls('/api/admin/fee-lab/publish')).toBe(1);
    });

    it('an expired session is renewed without resending the factor', async () => {
        fetchMock
            .mockResolvedValueOnce(reply(401, { success: false, message: 'Not authorized, token failed' }))
            .mockResolvedValueOnce(reply(200, { accessToken: 'fresh', user: { id: 1, role: 'ADMIN' } }));
        const err = await feeLab.publish(body).catch((e) => e);
        expect(err.code).toBe('SESSION_RENEWED');
        expect(calls('/api/admin/fee-lab/publish')).toBe(1);
        expect(assign).not.toHaveBeenCalled();
        expect(publishErrorCopy(err).body).toMatch(/Enter a new code/);
    });

    it('a session that cannot be renewed is reported, not redirected', async () => {
        fetchMock
            .mockResolvedValueOnce(reply(401, { success: false, message: 'Not authorized, token failed' }))
            .mockResolvedValueOnce(reply(401, { success: false, message: 'Refresh expired' }));
        const err = await feeLab.publish(body).catch((e) => e);
        expect(err.code).toBe('SESSION_EXPIRED');
        expect(calls('/api/admin/fee-lab/publish')).toBe(1);
        expect(assign).not.toHaveBeenCalled();
    });
});
