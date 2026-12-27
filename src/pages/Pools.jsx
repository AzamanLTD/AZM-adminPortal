/**
 * Pool Monitor: the four system pools, the rate the app quotes, and the two
 * treasury entries an operator makes by hand.
 *
 * GET /api/admin/system-health (reports.view) sends each pool as a number:
 * master crypto, hot wallet and profit & fees in USDC, and the fiat pool in
 * its own unit (GHS once the GHS authority is on, when it is left out of the
 * USDC total). GET /api/admin/payouts/settings (withdrawals.review) gives the
 * fiat pool's alert floor in the same unit.
 *
 * POST /api/war-room/corporate-purchase credits the master crypto pool (it
 * needs an Idempotency-Key, one per purchase); POST /api/war-room/cold-storage
 * only records a hardware-wallet movement made elsewhere. Both need
 * fees.manage (routes/warRoomRoutes.js), so they are offered only to an admin
 * known to hold it (lib/rights).
 *
 * While USDC is out of the portal (lib/cryptoScope) the page is the cedi
 * pool, its alert floor and the engine. The other pools, the rates and both
 * treasury entries are USDC only, and come back with the switch.
 */
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, ArrowUpDown, Banknote, Coins, Flame, Landmark, PiggyBank, RefreshCw, ShoppingCart, Sigma } from '@/components/icons';
import {
  Button, Card, CardBody, CardHead, CardTitle, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader,
  DialogTitle, Field, Input,
} from '@/components/forge';
import { Failed, PageHead, StatCard, refusedBy } from '@/components/kit';
import api from '@/lib/api';
import { useAuth } from '@/lib/AuthContext';
import { useGate } from '@/lib/inFlight';
import { whyNot } from '@/lib/rights';
import {
  coldStorageBody, corporatePurchaseBody, formatMoney, holdsRight, poolsTotalHint, readColdStorage, readCorporatePurchase,
  readPayoutSettings, readSystemHealth, refusalOf,
} from '@/lib/readers/finance';
import { usdcOn } from '@/lib/cryptoScope';
import { momentText } from '@/lib/dates';

const EMPTY_BUY = { usdcAmount: '', fiatSentTotal: '', discountRate: '', actualMarketRate: '' };
const EMPTY_COLD = { amountUsdc: '', direction: 'TO_COLD', notes: '' };

/** The server's names for a rate source and the engine's state, in words. */
const WORDS = /** @type {Record<string, string>} */ ({
  KOTANI_PAY: 'Kotani Pay', BINANCE_P2P: 'Binance P2P', AZM_ADMIN_OVERRIDE: 'Set by an admin', AZM_ADMIN_MOCK: 'Admin test rate', MOCK: 'Test rate',
});
/** @param {string | null} code */
const words = (code) => {
  if (!code) return null;
  if (WORDS[code]) return WORDS[code];
  if (!/^[A-Z0-9_]+$/.test(code)) return code;
  const s = code.toLowerCase().replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** @param {string | null} at */
const ago = (at) => (at ? momentText(at) : 'not recorded');
/** A fresh key for one purchase (reused if that same purchase is resent). */
const newKey = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `cp-${Date.now()}-${Math.random().toString(36).slice(2)}`);

export default function Pools() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const treasuryOff = holdsRight(user, 'fees.manage') ? null : whyNot(user, 'fees.manage');
  const health = useQuery({
    // Its own key: useSystemHealth caches the raw answer under ['admin', 'health'].
    queryKey: ['admin', 'health', 'pools'],
    queryFn: async () => {
      const read = readSystemHealth(await api.admin.systemHealth());
      if (!read) throw new Error('The system health answer was not in the shape this page reads.');
      return read;
    },
    refetchInterval: 15_000,
  });
  const payout = useQuery({
    queryKey: ['admin', 'payout-settings', 'read'],
    queryFn: async () => {
      const read = readPayoutSettings(await api.payouts.getSettings());
      if (!read) throw new Error('The payout settings answer was not in the shape this page reads.');
      return read;
    },
    staleTime: 60_000,
  });

  const h = health.data;
  const loading = health.isLoading;
  const failed = health.isError;
  const err = refusalOf(health.error);

  const fiat = h?.fiatPool;
  const floor = payout.data?.pool;
  const fiatLow = fiat?.value != null && floor?.alertThreshold != null && floor.currency === fiat.unit && fiat.value < floor.alertThreshold;
  const usdc = usdcOn();
  // The pool in cedis, or a dash: a pool the server still keeps in another
  // unit is not a cedi figure.
  const cediPool = fiat?.value != null && fiat.unit === 'GHS' ? formatMoney(fiat.value, 'GHS') : '—';
  const lowWords = usdc || fiat?.unit === 'GHS'
    ? `The ${usdc ? 'fiat' : 'cedi'} pool is below its alert floor of ${formatMoney(floor?.alertThreshold, fiat?.unit === 'GHS' ? 'GHS' : 'USDC')}. Top up the mobile-money float before payouts stall.`
    : 'The payout pool is below its alert floor. Top up the mobile-money float before payouts stall.';

  return (
    <div>
      <PageHead
        title="Pools"
        lede={usdc ? 'What each system pool holds now, each in its own currency, and the treasury entries made by hand.'
          : 'The cedis held for mobile-money payouts, and when the engine last did something.'}
        actions={<Button icon={RefreshCw} loading={health.isFetching && !loading} onClick={() => health.refetch()}>Refresh</Button>}
      />

      <section className="i-section">
        <div className="i-stat-row">
          {!usdc && (
            <StatCard
              label="Cedi pool"
              value={h ? cediPool : null}
              hint={fiat ? (fiat.value == null ? 'The server could not establish the pool state.'
                : fiat.unit === 'GHS' ? 'Held for mobile-money payouts' : 'This server does not keep the pool in cedis yet.') : undefined}
              tone={fiatLow ? 'stop' : 'neutral'}
              icon={Banknote} loading={loading} refused={refusedBy(health.error)} failed={failed}
            />
          )}
          {usdc && <StatCard label="Master crypto" value={h ? formatMoney(h.masterCryptoUsdc, 'USDC') : null} hint="USDC, cold and corporate" icon={Landmark} loading={loading} refused={refusedBy(health.error)} failed={failed || (h != null && h.masterCryptoUsdc == null)} />}
          {usdc && <StatCard label="Hot wallet" value={h ? formatMoney(h.hotWalletUsdc, 'USDC') : null} hint="USDC, on-chain payouts" icon={Flame} loading={loading} refused={refusedBy(health.error)} failed={failed || (h != null && h.hotWalletUsdc == null)} />}
          {usdc && <StatCard
            label="Fiat pool"
            value={fiat?.value != null ? formatMoney(fiat.value, fiat.unit === 'GHS' ? 'GHS' : 'USDC') : 'Not known'}
            hint={fiat ? (fiat.value == null ? 'The server could not establish the pool state.' : fiat.regime === 'GHS_AUTHORITY' ? 'GHS, mobile-money payouts' : 'Legacy pool, in USDC') : undefined}
            tone={fiatLow ? 'stop' : 'neutral'}
            icon={Banknote} loading={loading} refused={refusedBy(health.error)} failed={failed}
          />}
          {usdc && <StatCard label="Profit and fees" value={h ? formatMoney(h.profitFeesUsdc, 'USDC') : null} hint="USDC" icon={PiggyBank} loading={loading} refused={refusedBy(health.error)} failed={failed || (h != null && h.profitFeesUsdc == null)} />}
          {usdc && <StatCard
            label="System total"
            value={h ? formatMoney(h.totalUsdc, 'USDC') : null}
            hint={h ? poolsTotalHint(h) : undefined}
            icon={Sigma} loading={loading} refused={refusedBy(health.error)} failed={failed || (h != null && h.totalUsdc == null)}
          />}
        </div>
      </section>

      {failed ? (
        <section className="i-section">
          <Failed
            title={err.status === 403 ? 'The server refused: this page needs the reports.view permission.' : 'The pools could not be loaded just now.'}
            body={err.message}
            onRetry={() => health.refetch()}
          />
        </section>
      ) : (
        <>
          {fiatLow && floor && fiat && (
            <section className="i-section">
              <div className="i-banner i-banner--stop" role="status">
                <AlertTriangle size={16} strokeWidth={1.75} aria-hidden />
                <div className="i-banner__body">{lowWords}</div>
              </div>
            </section>
          )}
          {payout.isError && (
            <section className="i-section">
              <Failed inline title={`The ${usdc ? 'fiat' : 'cedi'} pool's alert floor could not be read: ${refusalOf(payout.error).message}`} onRetry={() => payout.refetch()} />
            </section>
          )}

          <section className="i-section">
            <div className="i-section__head">
              <div>
                <h2 className="i-h2">{usdc ? 'Rates and engine' : 'Engine'}</h2>
                <p className="i-section__lede">{usdc ? 'The cedi rates the app quotes and when the engine last did something.' : 'Whether the money engine answers, and when it last did something.'}</p>
              </div>
            </div>
            <Card>
              <CardBody>
                {loading || !h ? <div className="i-skel" style={{ height: 72 }} /> : (
                  <dl className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4" style={{ margin: 0 }}>
                    {usdc && <Fact label="Retail rate (sell USDC)" value={h.oracle.retail != null ? `1 USDC = ${formatMoney(h.oracle.retail, 'GHS')}` : 'Not set'} />}
                    {usdc && <Fact label="Corporate rate (buy USDC)" value={h.oracle.corporate != null ? `1 USDC = ${formatMoney(h.oracle.corporate, 'GHS')}` : 'Not set'} />}
                    {usdc && <Fact label="Rate source" value={words(h.oracle.source) || 'Unknown'} note={h.oracle.lastExternalSync ? `Last market reading ${ago(h.oracle.lastExternalSync)}` : 'No market reading recorded'} />}
                    <Fact label="Engine" value={words(h.engine.status) || 'Unknown'} note={`Last trade ${ago(h.engine.lastTrade)} · last deposit ${ago(h.engine.lastDeposit)}`} />
                  </dl>
                )}
              </CardBody>
            </Card>
          </section>

          {usdc && <section className="i-section">
            <div className="i-section__head">
              <div>
                <h2 className="i-h2">Treasury entries</h2>
                <p className="i-section__lede">Record a corporate USDC purchase (it credits the master crypto pool) or a cold-storage movement (a record only).</p>
              </div>
            </div>
            {treasuryOff ? (
              <Failed inline title={`Treasury entries are not offered to this account: ${treasuryOff}`} />
            ) : (
              <div className="i-grid-2">
                <CorporatePurchase onDone={() => qc.invalidateQueries({ queryKey: ['admin', 'health'] })} />
                <ColdStorage />
              </div>
            )}
          </section>}
        </>
      )}
    </div>
  );
}

/** @param {{ label: string, value: string, note?: string }} props */
function Fact({ label, value, note }) {
  return (
    <div className="min-w-0">
      <dt className="i-caption">{label}</dt>
      <dd className="i-num" style={{ margin: '6px 0 0', fontSize: 15, fontWeight: 600, color: 'var(--text)' }}>{value}</dd>
      {note && <dd className="i-small" style={{ margin: '2px 0 0' }}>{note}</dd>}
    </div>
  );
}

/** @param {{ onDone: () => void }} props */
function CorporatePurchase({ onDone }) {
  const [form, setForm] = useState(EMPTY_BUY);
  const [problem, setProblem] = useState(/** @type {string | null} */ (null));
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const gate = useGate();
  // One key per purchase: a resend of the same purchase replays, never credits twice.
  const [key, setKey] = useState(newKey);
  const checked = useMemo(() => corporatePurchaseBody(form), [form]);
  const saved = useMemo(() => {
    const m = Number(form.actualMarketRate); const d = Number(form.discountRate); const u = Number(form.usdcAmount);
    return Number.isFinite(m) && Number.isFinite(d) && Number.isFinite(u) && m > 0 && d > 0 && u > 0 ? (m - d) * u : null;
  }, [form]);

  /** @param {keyof typeof EMPTY_BUY} k @param {string} v */
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setProblem(null); setKey(newKey()); };

  // One request at a time: a second press while the first is out does nothing.
  const submit = () => gate.run(send);
  const send = async () => {
    if (!checked.ok) return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await api.warRoom.corporatePurchase(/** @type {{ body: object }} */ (checked).body, key);
      const ok = readCorporatePurchase(res);
      if (ok) {
        toast.success(`Purchase recorded. Master crypto now ${formatMoney(ok.masterCryptoUsdc, 'USDC')}.`);
        setForm(EMPTY_BUY);
        setKey(newKey());
        onDone();
      } else {
        setProblem('The server answered without confirming the purchase. Check the master crypto pool before entering it again.');
        onDone();
      }
      setConfirming(false);
    } catch (e) {
      const r = refusalOf(e);
      setProblem(r.status && r.status < 500 ? `The server refused: ${r.message}` : `Not confirmed: ${r.message} Check the master crypto pool before entering it again (a resend with this form unchanged is safe).`);
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHead>
        <CardTitle className="flex items-center gap-2">
          <ShoppingCart size={16} strokeWidth={1.75} style={{ color: 'var(--text-2)' }} aria-hidden />Corporate USDC purchase
        </CardTitle>
      </CardHead>
      <CardBody className="grid gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="USDC bought">{({ id }) => <Input id={id} inputMode="decimal" placeholder="5000" value={form.usdcAmount} onChange={(e) => set('usdcAmount', e.target.value)} />}</Field>
          <Field label="Cedis sent (GH₵)">{({ id }) => <Input id={id} inputMode="decimal" placeholder="76500" value={form.fiatSentTotal} onChange={(e) => set('fiatSentTotal', e.target.value)} />}</Field>
          <Field label="Rate paid (GH₵ per USDC)">{({ id }) => <Input id={id} inputMode="decimal" placeholder="15.30" value={form.discountRate} onChange={(e) => set('discountRate', e.target.value)} />}</Field>
          <Field label="Market rate (GH₵ per USDC)">{({ id }) => <Input id={id} inputMode="decimal" placeholder="15.45" value={form.actualMarketRate} onChange={(e) => set('actualMarketRate', e.target.value)} />}</Field>
        </div>
        {saved != null && (
          <p className="i-small" style={{ margin: 0, color: 'var(--text-2)' }}>
            Against the market rate this saved <span className="i-num">{formatMoney(saved, 'GHS')}</span>.
          </p>
        )}
        {problem && <Failed inline title={problem} />}
        <Button variant="primary" block disabled={!checked.ok || busy} onClick={() => setConfirming(true)}>Record the purchase</Button>
        {!checked.ok && Object.values(form).some(Boolean) && (
          <p className="i-small" style={{ margin: 0 }}>{/** @type {{ error: string }} */ (checked).error}</p>
        )}
      </CardBody>
      <Dialog open={confirming} onOpenChange={(/** @type {boolean} */ o) => { if (!o && !busy) setConfirming(false); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Credit the master crypto pool?</DialogTitle>
            <DialogDescription>
              {checked.ok
                ? `${formatMoney(form.usdcAmount, 'USDC')} bought for ${formatMoney(form.fiatSentTotal, 'GHS')}. The pool is credited and the purchase logged under your name.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>Cancel</Button>
            <Button variant="primary" loading={busy} disabled={!checked.ok} onClick={submit}>Credit the pool</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function ColdStorage() {
  const [form, setForm] = useState(EMPTY_COLD);
  const [problem, setProblem] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const gate = useGate();
  const checked = useMemo(() => coldStorageBody(form), [form]);
  /** @param {keyof typeof EMPTY_COLD} k @param {string} v */
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setProblem(null); };

  const submit = () => gate.run(send);
  const send = async () => {
    if (!checked.ok) return;
    setBusy(true);
    setProblem(null);
    try {
      const ok = readColdStorage(await api.warRoom.coldStorage(/** @type {{ body: object }} */ (checked).body));
      if (ok) { toast.success(ok.message); setForm(EMPTY_COLD); } else setProblem('The server answered without confirming the record.');
    } catch (e) {
      setProblem(`The server refused: ${refusalOf(e).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHead>
        <CardTitle className="flex items-center gap-2">
          <ArrowUpDown size={16} strokeWidth={1.75} style={{ color: 'var(--text-2)' }} aria-hidden />Cold storage movement
        </CardTitle>
      </CardHead>
      <CardBody className="grid gap-4">
        <p className="i-small" style={{ margin: 0 }}>A record of a hardware-wallet movement made outside the app. It does not move money or change a pool.</p>
        <Field label="Direction">
          {({ id }) => (
            <select id={id} className="f-input" value={form.direction} onChange={(e) => set('direction', e.target.value)}>
              <option value="TO_COLD">Hot wallet → cold storage</option>
              <option value="TO_HOT">Cold storage → hot wallet</option>
            </select>
          )}
        </Field>
        <Field label="USDC moved">{({ id }) => <Input id={id} inputMode="decimal" placeholder="10000" value={form.amountUsdc} onChange={(e) => set('amountUsdc', e.target.value)} />}</Field>
        <Field label="Note">{({ id }) => <Input id={id} placeholder="Routine rotation" value={form.notes} onChange={(e) => set('notes', e.target.value)} />}</Field>
        {problem && <Failed inline title={problem} />}
        <Button block icon={Coins} disabled={!checked.ok} loading={busy} onClick={submit}>Record the movement</Button>
      </CardBody>
    </Card>
  );
}
