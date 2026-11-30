// The real-backend suite's own safety (unit tests, no backend needed).
import { describe, expect, it, vi } from 'vitest';
import { SEED_MARKER, isSeedMarker, requireSeededDatabase } from './seedMarker.js';
import { upstreamOf } from './relay.js';

const answer = (status, body) => vi.fn(async () => ({ status, json: async () => body }));

describe('the suite writes only to the database the seed made', () => {
  it('accepts the marker row and nothing else', () => {
    expect(isSeedMarker(200, { success: true, business: { ...SEED_MARKER, id: 'x' } })).toBe(true);
    expect(isSeedMarker(404, { success: false })).toBe(false);
    expect(isSeedMarker(200, { success: true, business: { bizId: SEED_MARKER.bizId, businessName: 'Someone real' } })).toBe(false);
  });

  it('refuses to run against a backend without the marker', async () => {
    await expect(requireSeededDatabase('http://127.0.0.1:59001', answer(404, { success: false, message: 'Business not found.' })))
      .rejects.toThrow(/Refusing to run/);
    await expect(requireSeededDatabase('http://127.0.0.1:59002', vi.fn(async () => { throw new Error('ECONNREFUSED'); })))
      .rejects.toThrow(/Refusing to run/);
  });

  it('runs against the seeded copy, reading the marker through the public business route', async () => {
    const f = answer(200, { success: true, business: { ...SEED_MARKER } });
    await expect(requireSeededDatabase('http://127.0.0.1:59003', f)).resolves.toBeUndefined();
    expect(f).toHaveBeenCalledWith(`http://127.0.0.1:59003/api/business/${SEED_MARKER.bizId}`, expect.anything());
  });
});

describe('the relay', () => {
  it('connects to an IPv6 loopback without its brackets, and to a scheme\'s default port', () => {
    expect(upstreamOf('http://[::1]:5050')).toEqual({ hostname: '::1', port: 5050, host: '[::1]:5050' });
    expect(upstreamOf('http://localhost')).toEqual({ hostname: 'localhost', port: 80, host: 'localhost' });
    expect(upstreamOf('https://127.0.0.1')).toEqual({ hostname: '127.0.0.1', port: 443, host: '127.0.0.1' });
  });
});
