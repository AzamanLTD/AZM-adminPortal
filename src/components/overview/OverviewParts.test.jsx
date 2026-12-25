import { describe, expect, it, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { NeedsStrip, Figures, PlatformCard, QueueList, VerticalTile, AuditList } from './OverviewParts';
import { needsNow, queueLine, verticalFigures, VERTICALS } from '@/lib/overview';
import { Utensils, Fuel } from '@/components/icons';

// The switch for USDC (lib/cryptoScope) is off unless a test turns it on.
afterEach(() => vi.unstubAllEnvs());

const html = (n) => renderToStaticMarkup(n);
const spec = (key, read, figure = (v) => ({ n: v })) => ({ key, label: `Queue ${key}`, to: `/${key}`, read, figure });
const noop = () => {};

describe('Needs a human now', () => {
  it('names each waiting queue with its count and the ones it could not check', () => {
    const out = html(<NeedsStrip onOpen={noop} summary={needsNow([spec('a', { value: 3 }), spec('b', { value: 0 }), spec('c', { failed: true, error: new Error('x') })])} />);
    expect(out).toContain('data-state="waiting"');
    expect(out).toContain('Queue a');
    expect(out).toContain('>3<');
    expect(out).not.toContain('Queue b');
    expect(out).toContain('not checked');
    expect(out).not.toContain('Nothing is waiting');
  });
  it('says nothing is waiting only when all were read and empty', () => {
    const out = html(<NeedsStrip onOpen={noop} summary={needsNow([spec('a', { value: 0 }), spec('b', { value: 0 })])} />);
    expect(out).toContain('Nothing is waiting');
    expect(out).toContain('data-state="clear"');
  });
  it('does not say nothing is waiting while it is still counting', () => {
    const out = html(<NeedsStrip onOpen={noop} summary={needsNow([spec('a', { loading: true })])} />);
    expect(out).toContain('data-state="loading"');
    expect(out).not.toContain('Nothing is waiting');
  });
});

describe('Figures', () => {
  it('draws an unknown figure as a dash and never as 0', () => {
    const out = html(<Figures items={[
      { key: 'a', label: 'Known', value: 'GH₵ 12.00' },
      { key: 'b', label: 'Unknown', value: null },
      { key: 'c', label: 'Broken', value: null, state: 'failed' },
      { key: 'd', label: 'Refused', value: null, state: 'refused' },
    ]} />);
    expect(out).toContain('GH₵ 12.00');
    expect(out.match(/>—</g)).toHaveLength(3);
    expect(out).toContain('Could not be loaded just now.');
    expect(out).toContain('Not available to this admin.');
    expect(out).not.toMatch(/>0(\.00)?</);
  });
});

describe('Platform card', () => {
  const answer = { answeredAt: null, uptime: null, lastTradeCompleted: null, lastDeposit: null, rate: { retailGhsPerUsdc: null, source: null, lastSync: null } };
  it('is live only with an answer, and keeps unknown times as dashes', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    const out = html(<PlatformCard read={{ value: answer }} state="answering" liveFeed={null} />);
    expect(out).toContain('The server is answering');
    expect(out).toContain('Not set');
    expect(out).toContain('Live updates');
    expect(out).toContain('>—<');
  });
  it('says the server did not answer, with no figures from before', () => {
    const out = html(<PlatformCard read={{ failed: true, error: new Error('down'), value: answer }} state="unreachable" liveFeed={false} />);
    expect(out).toContain('The server did not answer');
    expect(out).toContain('data-testid="ov-health-failed"');
    expect(out).not.toContain('Last trade completed');
  });
});

describe('Queue list', () => {
  it('shows waiting, none, and not checked as different things', () => {
    const lines = [
      queueLine(spec('a', { value: 2 })), queueLine(spec('b', { value: 0 })),
      queueLine(spec('c', { failed: true, error: { statusCode: 403 } })), queueLine(spec('d', { failed: true, error: new Error('x') })),
    ];
    const out = html(<QueueList lines={lines} onOpen={noop} />);
    expect(out).toContain('waiting');
    expect(out).toContain('None');
    expect(out).toContain('Refused');
    expect(out).toContain('Not checked');
  });
});

describe('Vertical tile', () => {
  const fig = verticalFigures({ value: { openTabs: 4, finalizedTabs: 1, closedToday: 9 } });
  it('shows Eat from the dine-in answer', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    const out = html(<VerticalTile vertical={{ ...VERTICALS[0], icon: Utensils }} data={fig.eat} onOpen={noop} />);
    expect(out).toContain('data-state="ready"');
    expect(out).toContain('>4<');
    expect(out).toContain('Dine-in tabs kept in USDC only.');
  });
  it('says plainly that a vertical with no server route is not reported', () => {
    const out = html(<VerticalTile vertical={{ ...VERTICALS[4], icon: Fuel }} data={fig.fuel} onOpen={noop} />);
    expect(out).toContain('data-state="not-reported"');
    expect(out).toContain('Orders are not reported for this vertical yet.');
    expect(out.match(/>—</g)).toHaveLength(4);
    expect(out).not.toMatch(/>0</);
  });
  it('shows what was paid to businesses today where orders are not reported', () => {
    const paid = { value: { byVertical: [{ key: 'FUEL', payments: 2, amountGhs: '300.00' }] } };
    const out = html(<VerticalTile vertical={{ ...VERTICALS[4], icon: Fuel }} data={verticalFigures(undefined, paid).fuel} onOpen={noop} />);
    expect(out).toContain('GH₵ 300.00');
    expect(out.match(/>—</g)).toHaveLength(3);
  });
  it('shows dashes, not zeros, while Eat is loading or failed', () => {
    const loading = html(<VerticalTile vertical={{ ...VERTICALS[0], icon: Utensils }} data={verticalFigures({ loading: true }).eat} onOpen={noop} />);
    expect(loading).toContain('data-state="loading"');
    expect(loading.match(/>—</g)).toHaveLength(4);
    const failed = html(<VerticalTile vertical={{ ...VERTICALS[0], icon: Utensils }} data={verticalFigures({ failed: true }).eat} onOpen={noop} />);
    expect(failed).toContain('data-state="failed"');
  });
});

describe('Audit list', () => {
  it('lists the newest events and caps them', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ id: String(i), at: null, who: `Admin #${i}`, action: 'APPROVE_KYC', targetType: 'USER', targetId: String(i) }));
    const out = html(<AuditList read={{ value: { rows } }} limit={5} />);
    expect(out.match(/ov-audit__what/g)).toHaveLength(5);
    expect(out).toContain('Admin #0');
    expect(out).not.toContain('Admin #5');
  });
  it('says an empty log is empty and a failed read is a failure', () => {
    expect(html(<AuditList read={{ value: { rows: [] } }} />)).toContain('No audit events yet');
    const failed = html(<AuditList read={{ failed: true, error: new Error('x') }} />);
    expect(failed).toContain('ov-audit-failed');
    expect(failed).not.toContain('No audit events yet');
  });
});
