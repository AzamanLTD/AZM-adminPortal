// The control pages: what each reads, and what each change would send.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { controlStandIn } from '../../../e2e/standin/control.js';
import {
  readChecksSummary, readDeletionDetail, readDeletionSettings, readDeletions, readExceptions, readHeldMoney, readLaunch, readHidden, readOpenReport, readPutBack, readReportSave, readReports, readStuckDeposits, readWaiting,
} from './controls';
import { changeFor, confirmed } from '@/pages/Launch';
import { DECISIONS, ReportCard } from '@/pages/Reports';
import { Before, ReportFiles, choicesFor } from '@/components/ops/OpenReport';
import { erasureWords } from '@/pages/AccountDeletions';
import { endOfDay, featuredState } from '@/components/compliance/FeaturedCard';

const { routes } = controlStandIn(new URLSearchParams(), { isAdmin: true });
const ask = (verb, url, body = {}) => {
  const path = url.split('?')[0];
  const r = routes.find((x) => x.verb === verb && x.pattern.test(path));
  return r.answer(r.pattern.exec(path), body, url).body;
};

describe('each reader knows its answer, and only its answer', () => {
  it('reads the server’s shapes', () => {
    expect(readChecksSummary(ask('GET', '/api/admin/reconciliation/exceptions/summary'))).toMatchObject({ open: 3, stuckDeposits: 2, quarantined: 0 });
    expect(readExceptions(ask('GET', '/api/admin/reconciliation/exceptions'))).toHaveLength(3);
    expect(readStuckDeposits(ask('GET', '/api/admin/reconciliation/stuck-deposits'))[0]).toMatchObject({ id: '9181', amountGhs: '120.00' });
    expect(readDeletions(ask('GET', '/api/account-deletions/admin/requests?status=PENDING'))).toHaveLength(2);
    expect(readDeletionDetail(ask('GET', '/api/account-deletions/admin/requests/del-1')).blockers).toHaveLength(2);
    expect(readHeldMoney(ask('GET', '/api/account-deletions/admin/inbound-funds'))[0]).toMatchObject({ amount: '75.00', currency: 'GHS' });
    expect(readWaiting(ask('GET', '/api/early-access/admin/summary'))).toMatchObject({ save: 212 });
  });
  it('anything else is null, never an empty list or a 0', () => {
    for (const read of [readChecksSummary, readExceptions, readStuckDeposits, readReports, readLaunch, readWaiting, readDeletions, readDeletionDetail, readDeletionSettings, readHeldMoney]) {
      [null, {}, { success: true }, { items: {} }, { reports: [{}] }, { requests: [{}] }, { funds: [null] }].forEach((b) => expect(read(b)).toBe(null));
    }
  });
  it('blockers the server could not work out are unknown, not none', () => {
    expect(readDeletionDetail({ request: { id: 'a' }, liveBlockers: null }).blockers).toBe(null);
  });
});

describe('reports', () => {
  const [report, story] = readReports(ask('GET', '/api/admin/reports?status=OPEN')).items;
  const card = (r, may) => renderToStaticMarkup(<MemoryRouter><ReportCard report={r} may={may} onDecide={() => {}} /></MemoryRouter>);
  it('shows what was written and never loads a reported file', () => {
    expect(card(report, true)).toContain('Send the 600 to my momo first');
    expect(card(story, true)).toContain('One file, not shown here');
    expect(card(story, true)).not.toContain('files.example');
  });
  it('offers a decision only to an admin who may make one', () => {
    expect(card(report, true)).toContain('Mark as acted on');
    expect(card(report, false)).not.toContain('Mark as acted on');
  });
  it('asks for a note before a report is closed, and is done only when the server says so', () => {
    expect([DECISIONS.ACTIONED.reason, DECISIONS.DISMISSED.reason]).toEqual(['required', 'required']);
    expect(readReportSave({ success: true, report: { status: 'OPEN' } }, 'DISMISSED')).toBe(null);
    expect(readReportSave({ success: true }, 'DISMISSED')).toBe(null);
  });
});

describe('launch and features', () => {
  const setting = { on: true, locked: ['susu', 'send'], features: ['save', 'susu', 'bills', 'send'], configured: true };
  it('sends only the thing that changed', () => {
    expect(changeFor(setting, { kind: 'edition' }).body).toEqual({ launchEdition: false });
    expect(changeFor(setting, { kind: 'feature', key: 'susu' }).body).toEqual({ lockedFeatures: ['send'] });
    expect(changeFor(setting, { kind: 'feature', key: 'bills' }).body).toEqual({ lockedFeatures: ['susu', 'send', 'bills'] });
  });
  it('opening something to everyone is asked as the serious thing it is', () => {
    expect(changeFor(setting, { kind: 'edition' })).toMatchObject({ danger: true, words: expect.stringContaining('Susu, Send money') });
    expect(changeFor(setting, { kind: 'feature', key: 'bills' }).danger).toBe(false);
  });
  it('reads the saved list even while the edition is off', () => {
    expect(readLaunch({ setting: { launchEdition: false, lockedFeatures: [], storedLockedFeatures: ['susu'] }, features: ['susu'] })).toMatchObject({ on: false, locked: ['susu'] });
  });
  it('is saved only when the answer holds what was asked', () => {
    expect(confirmed({ ...setting, locked: ['send'] }, { lockedFeatures: ['send'] })).toBe(true);
    expect(confirmed(setting, { lockedFeatures: ['send'] })).toBe(false);
    expect(confirmed(setting, { launchEdition: false })).toBe(false);
    expect(confirmed(null, { launchEdition: false })).toBe(false);
  });
  it('how customers pay is read as sent, and not guessed when it is missing', () => {
    const read = (/** @type {object} */ more) => readLaunch({ setting: { launchEdition: true, lockedFeatures: [], ...more }, features: [] })?.money;
    expect(read({})).toBeNull();
    expect(read({ moneyPhase: 4, highestMoneyPhase: 1 })).toBeNull();
    // Chosen on a later release, then the server went back: what counts is what it can do now.
    expect(read({ moneyPhase: 1, storedMoneyPhase: 2, highestMoneyPhase: 1 })).toEqual({ now: 1, chosen: 2, highest: 1 });
  });
  it('changing how customers pay sends that alone, and is always asked as serious', () => {
    const money = { now: 1, chosen: 1, highest: 2 };
    const plan = changeFor({ ...setting, money }, { kind: 'money', phase: 2 });
    expect(plan).toMatchObject({ body: { moneyPhase: 2 }, danger: true, words: expect.stringContaining('checklist') });
    expect(changeFor({ ...setting, money: { ...money, now: 2, chosen: 2 } }, { kind: 'money', phase: 1 })).toMatchObject({ body: { moneyPhase: 1 }, words: expect.stringContaining('given back') });
    expect(confirmed({ ...setting, money }, { moneyPhase: 2 })).toBe(false);
    expect(confirmed({ ...setting, money: { ...money, chosen: 2 } }, { moneyPhase: 2 })).toBe(true);
  });
});

describe('small truths', () => {
  it('a rehearsal is never called real erasure', () => {
    expect(erasureWords({ enabled: true, dryRun: true, graceDays: 30 }).tag).toBe('Rehearsal only');
    expect(erasureWords({ enabled: false, dryRun: false, graceDays: null }).tag).toBe('Off');
    expect(erasureWords({ enabled: true, dryRun: false, graceDays: 30 }).tag).toBe('On');
  });
  it('a business whose time is over is not featured', () => {
    const now = Date.parse('2026-12-24T12:00:00Z');
    expect(featuredState(true, '2026-12-23T23:59:59Z', now)).toMatchObject({ on: false, tag: 'Ended' });
    expect(featuredState(true, endOfDay('2026-12-24'), now).on).toBe(true);
    expect(featuredState(null, null, now).tag).toBe('—');
    expect(endOfDay('')).toBe(null);
  });
});

describe('an opened report', () => {
  const opened = () => readOpenReport(ask('GET', '/api/admin/reports/rep-2'));
  it('holds the picture back until somebody asks for it', () => {
    const html = renderToStaticMarkup(<ReportFiles files={opened().files} />);
    expect(html).toContain('may be hard to look at');
    expect(html).not.toContain('files.example');
  });
  it('keeps only web addresses, and knows a film from a picture', () => {
    const files = (snapshot) => readOpenReport({ report: { id: 'x', snapshot }, history: { sameThing: 0, aboutPerson: 0, actedOn: 0, hides: [] } }).files;
    expect(files({ photoUrls: ['javascript:alert(1)', 'https://a.example/b.jpg', null], mediaUrl: 'https://a.example/video/upload/c' }))
      .toEqual([{ href: 'https://a.example/b.jpg', film: false }, { href: 'https://a.example/video/upload/c', film: true }]);
  });
  it('says what was done before, and never says 0 for what it could not read', () => {
    expect(renderToStaticMarkup(<Before report={readOpenReport(ask('GET', '/api/admin/reports/rep-1'))} />)).toContain('4 times, 1 acted on');
    expect(readOpenReport({ report: { id: 'x' }, history: { sameThing: null, aboutPerson: 0, actedOn: 0, hides: [] } })).toBe(null);
    expect(readOpenReport({ report: { id: 'x' } })).toBe(null);
  });
  it('a hidden thing can go back, or its writer be banned; with nobody behind it there is nobody to ban', () => {
    const names = (r) => choicesFor(r).map((c) => c.action);
    expect(names(opened())).toEqual(['HIDE', 'HIDE_AND_WARN', 'HIDE_AND_BAN']);
    expect(names({ ...opened(), hidden: { id: 'h', reason: null, at: null, by: null } })).toEqual(['PUT_BACK', 'HIDE_AND_BAN']);
    expect(names({ ...opened(), about: null })).toEqual(['HIDE']);
  });
  it('is done only when the server says so', () => {
    expect(readHidden({ success: true })).toBe(null);
    expect(readHidden({ hideId: 'h', finished: true, banStatus: 'BANNED_24H' })).toEqual({ hideId: 'h', banned: true });
    expect(readPutBack({ success: true })).toBe(null);
  });
  it('an older server that does not say what is hidden is not offered as open', () => {
    expect(readReports({ reports: [{ id: 'a' }] }).items[0].hidden).toBe(undefined);
    expect(readReports({ reports: [{ id: 'a', hidden: null }] }).items[0].hidden).toBe(null);
  });
});
