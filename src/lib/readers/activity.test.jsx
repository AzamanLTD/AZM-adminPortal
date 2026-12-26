import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { deviceWords, doorWords, looksLikeAProgram, readActivity, readRefused, whyRefused } from './activity';
import { Event } from '@/components/ops/PersonActivity';
import { RefusedGroup } from '@/components/ops/RefusedDoors';

const CURL = 'curl/8.21.0';
const event = (over = {}) => ({ id: '9', kind: 'DID', door: 'POST /api/friends/requests', status: 200, code: null, address: '10.0.0.1', device: 'Azaman (Android) Flutter', times: 1, at: new Date().toISOString(), ...over });

describe('activity in plain words', () => {
  it('names the narrower door first', () => {
    expect(doorWords('POST /api/admin/users/:id/ban')).toBe('The admin portal');
    expect(doorWords('POST /api/auth/admin-session/login')).toBe('Signing in to the admin portal');
    expect(doorWords('DELETE /api/stories/:id')).toBe('Deleting a story');
    expect(doorWords('POST /api/withdraw')).toBe('Taking money out');
    expect(doorWords('GET /api/something-new')).toBe('Another part of Azaman');
    expect(doorWords('GET /.env')).toBe('A page Azaman does not have');
  });

  it('tells a phone from a program', () => {
    expect(deviceWords('Azaman (Android) Flutter')).toBe('Azaman app on Android');
    expect(deviceWords('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Version/26.6 Safari/604.1')).toBe('Safari on an iPhone');
    expect(deviceWords('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159.0.0.0 Safari/537.36')).toBe('Chrome on Windows');
    expect([looksLikeAProgram(CURL), looksLikeAProgram(null), looksLikeAProgram('Azaman (iOS) Flutter')]).toEqual([true, true, false]);
  });

  it('says why, and never invents a figure', () => {
    expect(whyRefused(429, null)).toBe('Too many tries');
    expect(whyRefused(403, 'SSO_TOTP_DENIED')).toBe('Wrong authenticator code');
    const read = readActivity({ success: true, events: [event(), { kind: 'OTHER' }], made: { messages: 4 }, signedInOn: null });
    expect(read.events).toHaveLength(1);
    expect(read.made).toMatchObject({ messages: 4, orders: null });
    expect(read.signedInOn).toBeNull();
    expect(readActivity({ success: true })).toBeNull();
    expect(readRefused(undefined)).toBeNull();
  });

  it('shows a refusal as one', () => {
    const [refused] = readActivity({ success: true, events: [event({ kind: 'REFUSED', status: 403, door: 'POST /api/withdraw', device: CURL, times: 3 })] }).events;
    const html = renderToStaticMarkup(<Event e={refused} />);
    for (const words of ['Taking money out, 3 times', 'Not allowed', 'A program, not a phone or a browser', '10.0.0.1', 'Refused']) expect(html).toContain(words);
  });

  it('puts everything one stranger tried in one line', () => {
    const [group] = readRefused({ success: true, groups: [{
      address: '10.9.9.9', device: CURL, times: 40, doorCount: 5, at: new Date().toISOString(),
      person: { id: 52, username: 'stranger', banStatus: 'BANNED_INDEF' },
      doors: ['withdraw', 'deposit', 'azm-stake', 'trades', 'admin/x'].map((d) => ({ door: `POST /api/${d}`, status: 401, code: null, times: 2 })),
    }] });
    const html = renderToStaticMarkup(<MemoryRouter><RefusedGroup g={group} /></MemoryRouter>);
    for (const words of ['@stranger', 'Locked', 'Not a phone or browser', '10.9.9.9', '40', '2 more', '/users?q=stranger']) expect(html).toContain(words);
  });
});
