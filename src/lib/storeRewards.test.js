// Store rewards, admin side, against a stand-in that answers as backend PR 491
// does (storeRewards.standin.js): the real request layer (lib/api.js) talks to
// it, and the page's readers and checks read what comes back.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchFor, makeDraw, storeRewardsStandIn } from './storeRewards.standin';

let server = storeRewardsStandIn();
const fetchMock = vi.fn((...a) => fetchFor(server)(...a));
vi.stubGlobal('fetch', (...a) => fetchMock(...a));
vi.stubGlobal('window', { location: { pathname: '/store-rewards', assign: vi.fn() } });

const { storeRewardsAdmin } = await import('./api');
const S = await import('./storeRewards');

const fresh = (opts) => { server = storeRewardsStandIn(opts); fetchMock.mockClear(); };
const fails = (p) => p.then(() => null, (e) => e);
beforeEach(() => fresh());
afterAll(() => vi.unstubAllGlobals());

describe('the limits, as the server holds them', () => {
  it('reads every limit; cedi stays an exact string, counts stay numbers, nothing becomes USDC', async () => {
    const l = S.readLimits(await storeRewardsAdmin.limits());
    expect(l.values.maxRewardValueCedi).toBe('200.00');
    expect(l.values.maxPercentOff).toBe('30.00');
    expect(l.values.maxGrantsPerCustomerPerWeek).toBe(2);
    expect(l.values.requireKybVerified).toBe(true);
    expect(l.killSwitch).toBe(false);
    expect(l.source).toBe('defaults');
    expect(l.updatedAt).toBe(null);
    // Every limit the PR names is on the form, and each is a limit the server knows.
    for (const f of S.LIMIT_FIELDS) expect(l.values[f.key], f.key).not.toBe(null);
    expect(JSON.stringify(S.LIMIT_GROUPS)).not.toMatch(/usdc/i);
  });

  it('a value the server did not send is null, shown as a dash, and never 0', () => {
    const l = S.readLimits({ success: true, limits: { killSwitch: false } });
    expect(l.values.maxRewardValueCedi).toBe(null);
    expect(l.values.drawCooloffDays).toBe(null);
    expect(l.source).toBe(null);
    expect(S.showLimit(S.limitSpec('drawCooloffDays'), l.values.drawCooloffDays)).toBe('—');
    expect(S.showLimit(S.limitSpec('maxRewardValueCedi'), null)).toBe('—');
    expect(S.formFrom(l).drawCooloffDays).toBe('');
    // A real 0 the server sent stays 0.
    const zero = S.readLimits({ success: true, limits: { drawCooloffDays: 0, killSwitch: true } });
    expect(zero.values.drawCooloffDays).toBe(0);
    expect(S.showLimit(S.limitSpec('drawCooloffDays'), 0)).toBe('0 days');
    expect(zero.killSwitch).toBe(true);
  });

  it('an answer that is not the limits is not read as them', () => {
    expect(S.readLimits({ success: false })).toBe(null);
    expect(S.readLimits({ success: true })).toBe(null);
    expect(S.readLimits(null)).toBe(null);
    expect(S.readLimits({ success: true, limits: [] })).toBe(null);
  });

  it('shows cedi and percent as they are', () => {
    expect(S.showLimit(S.limitSpec('maxRewardValueCedi'), '200.00')).toBe('GH₵ 200.00');
    expect(S.showLimit(S.limitSpec('maxPercentOff'), '30.00')).toBe('30.00%');
    expect(S.showLimit(S.limitSpec('requireKybVerified'), true)).toBe('Yes');
  });
});

describe('saving limits: only what changed, and only a save when the server says so', () => {
  it('sends the changed limits in the types the server takes', async () => {
    const base = S.readLimits(await storeRewardsAdmin.limits());
    const form = { ...S.formFrom(base), maxRewardValueCedi: '150', maxPercentOff: '25.5', drawCooloffDays: '14' };
    const built = S.buildPatch(form, { requireKybVerified: true }, base);
    expect(built.ok).toBe(true);
    expect(built.patch).toEqual({ maxRewardValueCedi: '150.00', maxPercentOff: '25.50', drawCooloffDays: 14 });
    expect(built.changes.map((c) => `${c.label}: ${c.from} → ${c.to}`)).toContain('Highest reward value: GH₵ 200.00 → GH₵ 150.00');
  });

  it('a switch change goes as a boolean; an untouched form sends nothing', async () => {
    const base = S.readLimits(await storeRewardsAdmin.limits());
    expect(S.buildPatch(S.formFrom(base), { requireKybVerified: true }, base)).toMatchObject({ ok: false, patch: {} });
    expect(S.buildPatch(S.formFrom(base), { requireKybVerified: false }, base).patch).toEqual({ requireKybVerified: false });
  });

  it('a badly formed value is stopped on the page; its range is the server\'s to judge', async () => {
    const base = S.readLimits(await storeRewardsAdmin.limits());
    const b = S.buildPatch({ ...S.formFrom(base), maxGrantsPerCustomerPerWeek: '2.5', maxRewardValueCedi: 'abc', drawCooloffDays: '' }, {}, base);
    expect(b.ok).toBe(false);
    expect(Object.keys(b.errors).sort()).toEqual(['drawCooloffDays', 'maxGrantsPerCustomerPerWeek', 'maxRewardValueCedi']);
    // 5000 cedi is well formed, so it goes to the server, which refuses it.
    const big = S.buildPatch({ ...S.formFrom(base), maxPercentOff: '500' }, {}, base);
    expect(big.ok).toBe(true);
    expect(big.patch).toEqual({ maxPercentOff: '500.00' });
  });

  it('a save is read back from the server\'s answer', async () => {
    const patch = { maxRewardValueCedi: '150.00', drawCooloffDays: 14 };
    const res = await storeRewardsAdmin.updateLimits(patch);
    const saved = S.readSavedLimits(res, patch);
    expect(saved.values.maxRewardValueCedi).toBe('150.00');
    expect(saved.values.drawCooloffDays).toBe(14);
    expect(saved.source).toBe('admin');
    expect(saved.updatedById).toBe(7);
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(JSON.parse(put[1].body)).toEqual(patch);
    expect(String(put[0])).toMatch(/\/api\/store-rewards\/admin\/limits$/);
  });

  it('an answer that does not carry what was sent is not a save', () => {
    expect(S.readSavedLimits({ success: true, limits: { maxRewardValueCedi: '200.00', killSwitch: false } }, { maxRewardValueCedi: '150.00' })).toBe(null);
    expect(S.readSavedLimits({ success: true }, { drawCooloffDays: 1 })).toBe(null);
    expect(S.readSavedLimits({ success: true, limits: { killSwitch: true } }, { killSwitch: false })).toBe(null);
  });

  it('the server\'s validation error reaches the admin with the limit it names', async () => {
    const err = await fails(storeRewardsAdmin.updateLimits({ maxPercentOff: '500.00' }));
    expect(err.statusCode).toBe(400);
    expect(err.code).toBe('INVALID_LIMIT');
    const f = S.failureOf(err, 'save the limits');
    expect(f.kind).toBe('rejected');
    expect(f.title).toBe('maxPercentOff: must be from 1.00 to 100.00');
    expect(f.key).toBe('maxPercentOff');
    expect(server.state.limits.maxPercentOff).toBe('30.00');
  });

  it('limits that contradict each other are refused by the server and nothing changes', async () => {
    const err = await fails(storeRewardsAdmin.updateLimits({ minValidDays: 30 }));
    expect(S.failureOf(err, 'x').title).toBe('minValidDays cannot exceed maxValidDays.');
    expect(server.state.limits.minValidDays).toBe(1);
  });
});

describe('the global switch', () => {
  it('flipping it is a save of killSwitch, read back from the server', async () => {
    const off = await storeRewardsAdmin.updateLimits({ killSwitch: true });
    expect(S.readSavedLimits(off, { killSwitch: true }).killSwitch).toBe(true);
    const on = await storeRewardsAdmin.updateLimits({ killSwitch: false });
    expect(S.readSavedLimits(on, { killSwitch: false }).killSwitch).toBe(false);
  });

  it('the confirmation says what switching off does, and that it is logged', () => {
    const off = S.killSwitchPlan(true);
    expect(off.title).toMatch(/off for everyone/);
    expect(off.lines.join(' ')).toMatch(/Every business program stops/);
    expect(off.undo).toMatch(/audit log/);
    expect(S.killSwitchPlan(false).title).toMatch(/back on/);
  });
});

describe('what a failed request means', () => {
  it('503 is an honest "not available yet", and nothing changed', async () => {
    fresh({ installed: false });
    const err = await fails(storeRewardsAdmin.limits());
    expect(err.statusCode).toBe(503);
    const f = S.failureOf(err, 'read the limits');
    expect(f.kind).toBe('unavailable');
    expect(f.title).toBe('Store rewards are not available yet.');
  });

  it('403 names the refusal and the right it wanted', async () => {
    fresh({ permissions: ['users.view'] });
    const err = await fails(storeRewardsAdmin.updateLimits({ killSwitch: true }));
    expect(err.statusCode).toBe(403);
    const f = S.failureOf(err, 'flip the switch');
    expect(f.kind).toBe('refused');
    expect(f.title).toContain('platform.settings');
    expect(f.title).toMatch(/^The server refused/);
  });

  it('a server fault is "not confirmed", never "saved" and never "failed to save"', () => {
    const f = S.failureOf(Object.assign(new Error('Something went wrong.'), { statusCode: 500 }), 'save the limits');
    expect(f.kind).toBe('unconfirmed');
    expect(f.title).toMatch(/Not confirmed/);
    expect(S.failureOf(new Error('Failed to fetch'), 'save the limits').kind).toBe('unconfirmed');
  });

  it('an expired session says nothing was done', () => {
    const f = S.failureOf(Object.assign(new Error('x'), { statusCode: 401, code: 'SESSION_RENEWED' }), 'save');
    expect(f.kind).toBe('session');
    expect(f.title).toMatch(/nothing was done/);
  });
});

describe('the draws', () => {
  beforeEach(() => fresh({ draws: [makeDraw(), makeDraw({ id: 'draw-0', weekKey: '2026-11-30', status: 'SKIPPED', skipReason: 'NO_ENTRIES', entries: [], winners: [], spentCedi: '0.00' })] }));

  it('reads each draw with its audit: seed, commitment, entries, winners', async () => {
    const draws = S.readDraws(await storeRewardsAdmin.draws());
    expect(draws).toHaveLength(2);
    const d = draws[0];
    expect(d.seed).toBe('ab12cd34ef56');
    expect(d.seedCommitment).toBe('9f86d081884c7d65');
    expect(d.winners).toEqual([{ userId: 12, username: null, grantId: 'grant-9' }]);
    expect(d.verification).toEqual({ commitmentOk: true, winnersOk: true });
    expect(d.budgetCedi).toBe('300.00');
    expect(d.spentCedi).toBe('50.00');
    // Entries: two customers took part (the third was left out by the cool-off); 4 + 10 = 14 entries.
    expect(d.customers).toBe(2);
    expect(d.entryTotal).toBe(14);
    expect(S.excludedWords(d.entries[2].excluded)).toBe('Cool-off after a recent win');
  });

  it('a skipped draw says why; counts it cannot know are dashes, not 0', async () => {
    const draws = S.readDraws(await storeRewardsAdmin.draws());
    expect(draws[1].status).toBe('SKIPPED');
    expect(S.skipReasonWords(draws[1].skipReason)).toBe('Nobody qualified that week.');
    expect(S.drawStatusWords('SKIPPED')).toBe('Skipped');
    const odd = S.readDraw({ id: 'x' });
    expect(odd.customers).toBe(null);
    expect(odd.entryTotal).toBe(null);
    expect(odd.winners).toBe(null);
    expect(odd.spentCedi).toBe(null);
    expect(odd.verification).toBe(null);
  });

  it('a winner is named by username when the server sends one, else by id', () => {
    expect(S.winnerName({ userId: 12, username: 'ama' })).toBe('@ama');
    expect(S.winnerName({ userId: 12, username: null })).toBe('User #12');
    expect(S.winnerName({ userId: null, username: null })).toBe('—');
  });

  it('the list can be asked for one business', async () => {
    const body = await storeRewardsAdmin.draws('biz-9');
    expect(S.readDraws(body)).toEqual([]);
    expect(String(fetchMock.mock.calls.at(-1)[0])).toContain('?businessProfileId=biz-9');
  });

  it('running a draw: 201 is a draw run now, 200 is the draw already on record', async () => {
    const now = S.readRunDraw(await storeRewardsAdmin.runDraw({ businessProfileId: 'biz-2', weekKey: '2026-12-07' }));
    expect(now.alreadyRun).toBe(false);
    expect(now.draw.triggeredById).toBe(7);
    const again = S.readRunDraw(await storeRewardsAdmin.runDraw({ businessProfileId: 'biz-2', weekKey: '2026-12-07' }));
    expect(again.alreadyRun).toBe(true);
    expect(again.draw.id).toBe(now.draw.id);
    expect(S.readRunDraw({ success: true, alreadyRun: false })).toBe(null);
    expect(S.readRunDraw({ success: true, draw: makeDraw() })).toBe(null);
  });

  it('a business with no program is the server\'s refusal, shown as it is', async () => {
    const err = await fails(storeRewardsAdmin.runDraw({ businessProfileId: 'biz-none' }));
    const f = S.failureOf(err, 'run the draw');
    expect(f).toMatchObject({ kind: 'rejected', title: 'This business has no rewards program.' });
  });

  it('the run-a-draw form wants a business, and a Monday when a week is given', () => {
    expect(S.checkRunDraw({ businessProfileId: '', weekKey: '' }).errors.businessProfileId).toBeTruthy();
    expect(S.checkRunDraw({ businessProfileId: 'b', weekKey: '2026-12-08' }).errors.weekKey).toBeTruthy();
    expect(S.checkRunDraw({ businessProfileId: 'b', weekKey: '2026-12-31' }).errors.weekKey).toBeTruthy();
    expect(S.checkRunDraw({ businessProfileId: ' b ', weekKey: '2026-12-07' })).toMatchObject({ ok: true, body: { businessProfileId: 'b', weekKey: '2026-12-07' } });
    expect(S.checkRunDraw({ businessProfileId: 'b', weekKey: '' }).body).toEqual({ businessProfileId: 'b' });
    expect(S.isMondayKey('2026-02-30')).toBe(false);
  });

  it('the confirmation names the business, the week and that it cannot be re-rolled', () => {
    const plan = S.runDrawPlan({ businessProfileId: 'biz-1', weekKey: '' }, { businessProfileId: 'biz-1' });
    expect(plan.lines.join(' ')).toMatch(/biz-1/);
    expect(plan.undo).toMatch(/cannot be re-rolled/);
  });
});

describe('cancelling a voucher', () => {
  it('needs an id and a reason of at most 300 characters', () => {
    expect(S.checkRevoke({ grantId: '', reason: '' }).errors).toEqual({ grantId: expect.any(String), reason: expect.any(String) });
    expect(S.checkRevoke({ grantId: 'g', reason: 'x'.repeat(301) }).errors.reason).toMatch(/300/);
    expect(S.checkRevoke({ grantId: ' g ', reason: ' Given by mistake ' })).toMatchObject({ ok: true, grantId: 'g', reason: 'Given by mistake' });
  });

  it('is a cancellation only when the server says this voucher is REVOKED', async () => {
    const res = await storeRewardsAdmin.revokeGrant('grant-1', 'Given by mistake');
    expect(S.readRevoked(res, 'grant-1')).toBe(true);
    expect(S.readRevoked(res, 'grant-3')).toBe(false);
    expect(S.readRevoked({ success: true }, 'grant-1')).toBe(false);
    expect(server.state.grants['grant-1'].status).toBe('REVOKED');
    const call = fetchMock.mock.calls.at(-1);
    expect(String(call[0])).toMatch(/\/api\/store-rewards\/admin\/grants\/grant-1\/revoke$/);
    expect(JSON.parse(call[1].body)).toEqual({ reason: 'Given by mistake' });
  });

  it('the server\'s refusals reach the admin as they are', async () => {
    expect(S.failureOf(await fails(storeRewardsAdmin.revokeGrant('grant-2', 'oops')), 'x').title).toBe('A used voucher cannot be cancelled.');
    expect(S.failureOf(await fails(storeRewardsAdmin.revokeGrant('nope', 'oops')), 'x').title).toBe('Voucher not found.');
    expect(S.failureOf(await fails(storeRewardsAdmin.revokeGrant('grant-1', '  ')), 'x').title).toMatch(/reason/);
  });

  it('an id is encoded into the path', async () => {
    await fails(storeRewardsAdmin.revokeGrant('a/b c', 'r'));
    expect(String(fetchMock.mock.calls.at(-1)[0])).toContain('/grants/a%2Fb%20c/revoke');
  });
});
