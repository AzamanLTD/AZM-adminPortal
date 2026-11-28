import { Link } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useGlobalSettings, useUpdateSettings, useProfitBreakdown } from '@/lib/useAdminData';
import { Button, ConfirmDestructive } from '@/components/forge';
import { Input } from '@/components/forge';
import { toast } from 'sonner';
import api from '@/lib/api';
import { readRevenueBreakdown } from '@/lib/revenueBreakdown';
import { projectFeeEngineRevenue } from '@/lib/feeEngineProjection';
import { readSettingsChange, SETTINGS_CHANGE_ACTION } from '@/lib/feeChangeHistory';
import { Calculator, Save, AlertTriangle, TrendingUp, RotateCcw, History, BarChart3, Clock, ArrowUp, ArrowDown } from 'lucide-react';

/** @typedef {import('@/types/adminSettings').AdminSettings} AdminSettings */
/** @typedef {Record<string, string>} FeeForm */

function pct(v) { return (parseFloat(String(v)) * 100).toFixed(2); }
function asPct(v) { return parseFloat(v) / 100; }

/** The form's text values for the saved settings (what Reset goes back to). @param {AdminSettings} s @returns {FeeForm} */
function formFromSettings(s) {
  return {
    p2pFeePct: pct(s.p2pFeePct),
    bankMargin: pct(s.bankMargin),
    thirdPartyMargin: pct(s.thirdPartyMargin),
    vendorShareUnder1k: pct(s.vendorShareUnder1k),
    vendorShareOver1k: pct(s.vendorShareOver1k),
    tierThreshold: String(s.tierThreshold),
    vendorMinCollateral: String(s.vendorMinCollateral),
    baseExitFeePct: pct(s.baseExitFeePct),
    fiatWithdrawalFeePct: pct(s.fiatWithdrawalFeePct),
    cryptoWithdrawalFeePct: pct(s.cryptoWithdrawalFeePct),
    cryptoPlatformFeePct: pct(s.cryptoPlatformFeePct),
  };
}

/** The form's values as the backend stores them (fractions; amounts as numbers). @param {FeeForm} f */
function formToFractions(f) {
  return {
    bankMargin: asPct(f.bankMargin),
    thirdPartyMargin: asPct(f.thirdPartyMargin),
    vendorShareUnder1k: asPct(f.vendorShareUnder1k),
    vendorShareOver1k: asPct(f.vendorShareOver1k),
    tierThreshold: parseFloat(f.tierThreshold),
    vendorMinCollateral: parseFloat(f.vendorMinCollateral),
    baseExitFeePct: asPct(f.baseExitFeePct),
    fiatWithdrawalFeePct: asPct(f.fiatWithdrawalFeePct),
    cryptoWithdrawalFeePct: asPct(f.cryptoWithdrawalFeePct),
    cryptoPlatformFeePct: asPct(f.cryptoPlatformFeePct),
  };
}

/** $1.2M / $3.4K / $12.50 @param {number} n */
function fmtUSD(n) {
  const v = Number(n) || 0;
  const sign = v < 0 ? '−' : '';
  const a = Math.abs(v);
  if (a >= 1000000) return `${sign}$${(a / 1000000).toFixed(2)}M`;
  if (a >= 1000) return `${sign}$${(a / 1000).toFixed(1)}K`;
  return `${sign}$${a.toFixed(2)}`;
}

/** One amount, or a range when the low and high ends differ. @param {number} low @param {number} high */
function fmtRange(low, high) {
  return Math.abs(high - low) < 0.005 ? fmtUSD(low) : `${fmtUSD(low)} – ${fmtUSD(high)}`;
}

// P2P methods whose rate the Fee Lab publishes (backend src/lib/feeLabCatalog.js).
const FEE_LAB_P2P_METHODS = new Set(['ZELLE', 'CASHAPP', 'APPLE_PAY', 'GOOGLE_PAY', 'VENMO', 'PAYPAL', 'WISE', 'REVOLUT', 'WESTERN_UNION', 'WIRE_TRANSFER']);

function SettingRow({ label, description, value, onChange, min = 0, max = 100, unit = '%', warning = '', feeLab = false }) {
  return (
    <div className="flex items-start gap-4 py-4 border-b border-line last:border-0">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-ink-primary">{label}</p>
        <p className="text-xs text-ink-3 mt-0.5">{description}</p>
        {feeLab && <p className="text-xs text-ink-3 mt-1">Published from the Fee Lab (second factor, audited). <Link to="/fee-lab" className="underline">Change it in the Fee Lab</Link></p>}
        {warning && <p className="text-xs text-[var(--f-warn)] mt-1">⚠ {warning}</p>}
      </div>
      <div className="flex items-center gap-2 w-32 flex-shrink-0">
        <Input
          type="number"
          min={min}
          max={max}
          step="0.01"
          value={value}
          disabled={feeLab}
          onChange={(e) => onChange(e.target.value)}
          className="bg-[var(--f-surface-sunken)] border-line text-[var(--f-text)] text-sm text-right"
        />
        <span className="text-sm text-ink-2">{unit}</span>
      </div>
    </div>
  );
}

function P2PCalculator({ settings, rate }) {
  const [amount, setAmount] = useState(500);
  const [method, setMethod] = useState('3rd_party');

  const threshold = parseFloat(settings.tierThreshold || 1000);
  const isCorp = amount >= threshold;
  const vendorShare = isCorp
    ? parseFloat(settings.vendorShareOver1k || 0.50)
    : parseFloat(settings.vendorShareUnder1k || 0.40);
  const adminShare = 1 - vendorShare;
  const feePct = parseFloat(settings.p2pFeePct || 0.02);
  const marginPct = method === 'bank'
    ? parseFloat(settings.bankMargin || 0.03)
    : parseFloat(settings.thirdPartyMargin || 0.02);

  const platformFee = amount * feePct;
  const adminEarns = platformFee * adminShare;
  const vendorEarns = platformFee * vendorShare;
  const margin = amount * marginPct;
  const totalPlatform = adminEarns + margin;

  return (
    <div className="bg-[var(--f-surface-raised)] border border-line rounded-xl p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Calculator className="w-4 h-4 text-[var(--f-ok)]" />
        <h3 className="text-sm font-semibold text-ink-2">P2P Trade Simulator</h3>
        <span className="ml-auto text-xs text-ink-3">Live preview</span>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-xs text-ink-2 block mb-1">Trade Amount ($)</label>
          <Input
            type="number"
            value={amount}
            onChange={(e) => setAmount(parseFloat(e.target.value) || 0)}
            className="bg-[var(--f-surface-sunken)] border-line text-[var(--f-text)]"
          />
        </div>
        <div>
          <label className="text-xs text-ink-2 block mb-1">Payment Method</label>
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            className="w-full bg-[var(--f-surface-sunken)] border border-line rounded-lg px-3 py-2 text-sm text-[var(--f-text)]"
          >
            <option value="3rd_party">CashApp / PayPal</option>
            <option value="bank">Bank Transfer</option>
          </select>
        </div>
      </div>

      <div className={`text-xs px-3 py-1.5 rounded-full inline-flex ${isCorp ? 'bg-[var(--f-surface-sunken)] text-[var(--f-tint-color)]' : 'bg-[var(--f-info-bg)] text-[var(--f-info)]'}`}>
        {isCorp ? `Over $${threshold} — Corporate tier` : `Under $${threshold} — Standard tier`}
      </div>

      <div className="grid grid-cols-2 gap-3">
        {[
          { label: 'Platform Fee Collected', usd: platformFee, color: 'text-[var(--f-ok)]' },
          { label: `Margin (${(marginPct * 100).toFixed(1)}%)`, usd: margin, color: 'text-[var(--f-info)]' },
          { label: `Admin Earnings (${(adminShare * 100).toFixed(0)}%)`, usd: adminEarns, color: 'text-[var(--f-tint-color)]' },
          { label: `Vendor Earnings (${(vendorShare * 100).toFixed(0)}%)`, usd: vendorEarns, color: 'text-[var(--f-warn)]' },
        ].map(({ label, usd, color }) => (
          <div key={label} className="bg-[var(--f-surface-sunken)] rounded-lg p-3">
            <p className="text-xs text-ink-3">{label}</p>
            <p className={`text-lg font-bold mt-1 ${color}`}>${usd.toFixed(2)}</p>
            {rate && <p className="text-xs text-ink-3">GHS {(usd * rate).toFixed(2)}</p>}
          </div>
        ))}
      </div>

      <div className="bg-[var(--f-ok-bg)] border border-[var(--f-ok)] rounded-lg p-3 flex justify-between items-center">
        <span className="text-sm font-medium text-emerald-300">Total Platform Revenue</span>
        <div className="text-right">
          <p className="text-xl font-bold text-[var(--f-ok)]">${totalPlatform.toFixed(2)}</p>
          {rate && <p className="text-xs text-ink-3">GHS {(totalPlatform * rate).toFixed(2)}</p>}
        </div>
      </div>
    </div>
  );
}

function WithdrawalCalculator({ settings, rate }) {
  const [amount, setAmount] = useState(200);
  const [type, setType] = useState('fiat');
  const fiatFee = parseFloat(settings.fiatWithdrawalFeePct || 0.02);
  const cryptoGas = parseFloat(settings.cryptoWithdrawalFeePct || 0.01);
  const cryptoPlatform = parseFloat(settings.cryptoPlatformFeePct || 0.00);
  const feePct = type === 'fiat' ? fiatFee : cryptoGas + cryptoPlatform;
  const feeAmount = amount * feePct;
  const userReceives = amount - feeAmount;

  return (
    <div className="bg-[var(--f-surface-raised)] border border-line rounded-xl p-5 space-y-4">
      <div className="flex items-center gap-2">
        <TrendingUp className="w-4 h-4 text-[var(--f-info)]" />
        <h3 className="text-sm font-semibold text-ink-2">Withdrawal Simulator</h3>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-xs text-ink-2 block mb-1">Withdrawal Amount ($)</label>
          <Input type="number" value={amount} onChange={(e) => setAmount(parseFloat(e.target.value) || 0)} className="bg-[var(--f-surface-sunken)] border-line text-[var(--f-text)]" />
        </div>
        <div>
          <label className="text-xs text-ink-2 block mb-1">Type</label>
          <select value={type} onChange={(e) => setType(e.target.value)} className="w-full bg-[var(--f-surface-sunken)] border border-line rounded-lg px-3 py-2 text-sm text-[var(--f-text)]">
            <option value="fiat">Fiat (MTN MoMo)</option>
            <option value="crypto">Crypto (USDC)</option>
          </select>
        </div>
      </div>
      {type === 'crypto' && (
        <div className="bg-[var(--f-surface-sunken)] rounded-lg p-3 text-xs space-y-1">
          <div className="flex justify-between">
            <span className="text-ink-2">Gas fee ({(cryptoGas * 100).toFixed(2)}%)</span>
            <span className="text-[var(--f-warn)]">${(amount * cryptoGas).toFixed(2)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-2">Platform fee ({(cryptoPlatform * 100).toFixed(2)}%)</span>
            <span className="text-[var(--f-tint-color)]">${(amount * cryptoPlatform).toFixed(2)}</span>
          </div>
        </div>
      )}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Total Fee Rate', value: `${(feePct * 100).toFixed(2)}%`, color: 'text-[var(--f-warn)]' },
          { label: 'Platform Earns', usd: feeAmount, color: 'text-[var(--f-ok)]' },
          { label: 'User Receives', usd: userReceives, color: 'text-[var(--f-info)]' },
        ].map(({ label, value, usd, color }) => (
          <div key={label} className="bg-[var(--f-surface-sunken)] rounded-lg p-3">
            <p className="text-xs text-ink-3">{label}</p>
            <p className={`text-base font-bold mt-1 ${color}`}>{value || `$${usd?.toFixed(2)}`}</p>
            {usd !== undefined && rate && <p className="text-xs text-ink-3">GHS {(usd * rate).toFixed(2)}</p>}
          </div>
        ))}
      </div>
      {type === 'crypto' && cryptoPlatform === 0 && (
        <p className="text-xs text-[var(--f-warn)]">Platform crypto fee is 0% — you only earn gas. Set a platform fee below if desired.</p>
      )}
    </div>
  );
}


// ─── PROJECTED REVENUE IMPACT ────────────────────────────────────────────────
/**
 * Booked revenue (last 30 days, from the profit breakdown) and what the values
 * on this page would do to it at the same volume (lib/feeEngineProjection).
 * @param {{ saved: AdminSettings | undefined, draft: Record<string, number> }} props
 */
function ProjectedRevenue({ saved, draft }) {
  const { data, isLoading, isError, refetch } = useProfitBreakdown('30d');

  if (isLoading || isError) {
    return (
      <div className="bg-[var(--f-surface-raised)] border border-line rounded-xl p-6">
        <h2 className="text-sm font-semibold text-[var(--f-ok)] uppercase tracking-wide mb-3">Projected Revenue Impact</h2>
        {isLoading
          ? <p className="text-ink-3 text-sm">Loading revenue data…</p>
          : <p className="text-ink-3 text-sm">Revenue data could not load. <button type="button" className="underline" onClick={() => refetch()}>Try again</button></p>}
      </div>
    );
  }

  const revenue = readRevenueBreakdown(data, '30d');
  const p = projectFeeEngineRevenue({ breakdown: revenue, saved, draft });
  const days = revenue.periodDays;
  const deltaUp = p.deltaHighUsdc > 0.005;
  const deltaDown = p.deltaLowUsdc < -0.005;
  const deltaTone = deltaUp && !deltaDown ? 'text-[var(--f-ok)]' : deltaDown && !deltaUp ? 'text-[var(--f-bad)]' : 'text-[var(--f-text)]';

  // Recent daily revenue for the sparkline (below zero on a day refunds outweigh fees).
  const recentDays = revenue.daily.slice(-14);
  const maxProfit = Math.max(...recentDays.map((d) => Math.abs(d.profitUsdc)), 0.01);

  return (
    <div className="bg-[var(--f-surface-raised)] border border-line rounded-xl p-6 space-y-4">
      <div className="flex items-center gap-2">
        <BarChart3 className="w-4 h-4 text-[var(--f-ok)]" />
        <h2 className="text-sm font-semibold text-[var(--f-ok)] uppercase tracking-wide">Projected Revenue Impact</h2>
        <Link to="/profits" className="ml-auto text-xs text-ink-3 underline">Revenue details</Link>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-[var(--f-surface-sunken)] rounded-xl p-3 border border-line/50">
          <p className="text-[10px] uppercase tracking-wide text-ink-3">Booked, last {days} days</p>
          <p className="text-lg font-bold text-[var(--f-text)] mt-1">{fmtUSD(revenue.totalUsdc)}</p>
          <p className="text-[10px] text-ink-3 mt-0.5">{fmtUSD(revenue.avgDailyUsdc)}/day avg</p>
        </div>
        <div className="bg-[var(--f-surface-sunken)] rounded-xl p-3 border border-line/50">
          <p className="text-[10px] uppercase tracking-wide text-ink-3">With these values, per month</p>
          <p className={`text-lg font-bold mt-1 ${deltaTone}`}>{fmtRange(p.projectedLowUsdc, p.projectedHighUsdc)}</p>
          {deltaUp || deltaDown ? (
            <p className={`text-[10px] mt-0.5 flex items-center gap-1 ${deltaTone}`}>
              {deltaUp && !deltaDown ? <ArrowUp className="w-2.5 h-2.5" /> : deltaDown && !deltaUp ? <ArrowDown className="w-2.5 h-2.5" /> : null}
              {fmtRange(p.deltaLowUsdc, p.deltaHighUsdc)} vs {fmtUSD(p.currentMonthlyUsdc)} today
            </p>
          ) : (
            <p className="text-[10px] text-ink-3 mt-0.5">{p.changed ? 'These changes do not move booked revenue' : 'Change a value to see its impact'}</p>
          )}
        </div>
        <div className="bg-[var(--f-surface-sunken)] rounded-xl p-3 border border-line/50">
          <p className="text-[10px] uppercase tracking-wide text-ink-3">Charges, last {days} days</p>
          <p className="text-lg font-bold text-[var(--f-text)] mt-1">{revenue.transactions.toLocaleString()}</p>
          <p className="text-[10px] text-ink-3 mt-0.5">{(revenue.transactions / days).toFixed(revenue.transactions / days < 10 ? 1 : 0)}/day avg</p>
        </div>
      </div>

      {(p.levers.length > 0 || p.unaffected.length > 0) && (
        <div className="space-y-2">
          {p.levers.map((l) => (
            <div key={l.source} className="bg-[var(--f-surface-sunken)] rounded-lg p-3 border border-line/30">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-[var(--f-text)]">{l.label}</span>
                <span className="text-xs text-ink-2 font-mono">{fmtUSD(l.bookedMonthlyUsdc)} → {fmtRange(l.lowUsdc, l.highUsdc)} /month</span>
              </div>
              <p className="text-[10px] text-ink-3 mt-1">{l.note}</p>
            </div>
          ))}
          {p.unaffected.map((u) => (
            <p key={u.key} className="text-[10px] text-ink-3"><span className="text-ink-2">{u.key}:</span> {u.why}</p>
          ))}
        </div>
      )}

      {/* Revenue by source */}
      <div>
        <h3 className="text-xs text-ink-2 mb-2">Revenue by Source ({days}d)</h3>
        <div className="space-y-1.5">
          {revenue.sources.map((src) => {
            const share = revenue.totalUsdc > 0 ? ((src.totalUsdc / revenue.totalUsdc) * 100) : 0;
            return (
              <div key={src.source} className="flex items-center gap-3">
                <span className="text-xs text-ink-2 w-40 truncate" title={src.source}>{src.label}</span>
                <div className="flex-1 h-2 bg-[var(--f-surface-sunken)] rounded-full overflow-hidden">
                  <div className="h-full bg-[var(--f-ok)]/60 rounded-full" style={{ width: `${Math.min(100, Math.max(share, src.totalUsdc > 0 ? 2 : 0))}%` }} />
                </div>
                <span className="text-xs text-[var(--f-text)] font-mono w-20 text-right">{fmtUSD(src.totalUsdc)}</span>
                <span className="text-[10px] text-ink-3 w-10 text-right">{share.toFixed(0)}%</span>
              </div>
            );
          })}
          {revenue.sources.length === 0 && (
            <p className="text-xs text-ink-3 text-center py-2">No revenue in this period</p>
          )}
        </div>
        {revenue.excluded.count > 0 && (
          <p className="text-[10px] text-ink-3 mt-2">
            Not counted: {fmtUSD(revenue.excluded.totalUsdc)} that passed through ({revenue.excluded.items.map((i) => i.label.toLowerCase()).join(', ')}).
          </p>
        )}
      </div>

      {/* 14-day sparkline */}
      {recentDays.length > 0 && (
        <div>
          <h3 className="text-xs text-ink-2 mb-2">Daily Revenue (last {recentDays.length} days)</h3>
          <div className="flex items-end gap-1 h-16">
            {recentDays.map((d) => {
              const height = Math.max((Math.abs(d.profitUsdc) / maxProfit) * 100, 2);
              return (
                <div key={d.date} className={`flex-1 ${d.profitUsdc < 0 ? 'bg-[var(--f-bad)]/40' : 'bg-[var(--f-ok)]/40 hover:bg-[var(--f-ok)]/70'} rounded-t transition-colors group relative`} style={{ height: `${height}%` }}>
                  <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-[var(--f-surface-sunken)] border border-line rounded px-1.5 py-0.5 text-[10px] text-[var(--f-text)] opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap z-10">
                    {d.date}: {fmtUSD(d.profitUsdc)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(deltaUp || deltaDown) && (
        <div className={`rounded-lg p-3 flex items-center gap-2 ${deltaDown && !deltaUp ? 'bg-[var(--f-bad-bg)] border border-[var(--f-bad)]' : 'bg-[var(--f-ok-bg)] border border-[var(--f-ok)]'}`}>
          <AlertTriangle className={`w-4 h-4 flex-shrink-0 ${deltaTone}`} />
          <p className="text-xs text-ink-2">
            At the same volume, these values would change monthly revenue by {fmtRange(p.deltaLowUsdc, p.deltaHighUsdc)}. Save to apply them.
          </p>
        </div>
      )}
    </div>
  );
}

// ─── CHANGE HISTORY ──────────────────────────────────────────────────────────
/** @param {unknown} key @param {unknown} v */
function fmtValue(key, v) {
  if (v === undefined || v === null || v === '') return '?';
  const n = typeof v === 'number' || typeof v === 'string' ? parseFloat(String(v)) : NaN;
  if (isNaN(n)) return String(v);
  const k = String(key).toLowerCase();
  if (k.includes('pct') || k.includes('margin') || k.includes('share')) return `${(n * 100).toFixed(2)}%`;
  return String(n);
}

/** @param {string | null} d */
function timeAgo(d) {
  if (!d) return '—';
  const diff = Date.now() - new Date(d).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(d).toLocaleDateString();
}

function ChangeHistory() {
  // Every settings change (this page, a Fee Lab publish, money settings) is
  // logged as UPDATE_SETTINGS; lib/feeChangeHistory reads each origin's shape.
  const { data, isLoading, isError } = useQuery({
    queryKey: ['admin', 'audit-log', 'fee-changes'],
    queryFn: () => api.auditLog.list(1, { action: SETTINGS_CHANGE_ACTION }),
    staleTime: 30000,
  });

  const entries = (Array.isArray(data?.logs) ? data.logs : []).map(readSettingsChange);

  return (
    <div className="bg-[var(--f-surface-raised)] border border-line rounded-xl p-6 space-y-3">
      <div className="flex items-center gap-2">
        <History className="w-4 h-4 text-[var(--f-info)]" />
        <h2 className="text-sm font-semibold text-[var(--f-info)] uppercase tracking-wide">Fee Change History</h2>
      </div>

      {isLoading && <p className="text-ink-3 text-sm">Loading…</p>}
      {isError && <p className="text-ink-3 text-sm">The change history could not load.</p>}

      {!isLoading && !isError && entries.length === 0 && (
        <p className="text-ink-3 text-sm text-center py-3">No fee changes logged</p>
      )}

      {!isLoading && entries.length > 0 && (
        <div className="space-y-2">
          {entries.slice(0, 10).map((entry) => (
            <div key={entry.id} className="bg-[var(--f-surface-sunken)] rounded-lg p-3 border border-line/30">
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2">
                  <Clock className="w-3 h-3 text-ink-3" />
                  <span className="text-xs text-ink-2">{entry.who}</span>
                  <span className="text-[10px] text-ink-3">{timeAgo(entry.at)}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-line/50 text-ink-3">{entry.origin}</span>
                </div>
                <span className="text-[10px] text-ink-3">{entry.items.length} field{entry.items.length !== 1 ? 's' : ''} changed</span>
              </div>
              {entry.reason && <p className="text-[10px] text-ink-3 mt-0.5">“{entry.reason}”</p>}
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {entry.items.slice(0, 5).map((item) => (
                  <span key={item.key} title={`${fmtValue(item.key, item.old)} → ${fmtValue(item.key, item.new)}`}
                    className="text-[10px] px-2 py-0.5 rounded-full bg-line/50 text-ink-2 inline-flex items-center gap-1">
                    {item.key}
                    {item.direction === 'up' && <ArrowUp className="w-2.5 h-2.5 text-[var(--f-ok)]" />}
                    {item.direction === 'down' && <ArrowDown className="w-2.5 h-2.5 text-[var(--f-bad)]" />}
                  </span>
                ))}
                {entry.items.length > 5 && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-line/50 text-ink-3">
                    +{entry.items.length - 5} more
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function FeeEngine() {
  const globalSettings = useGlobalSettings();
  const { isLoading } = globalSettings;
  /** @type {AdminSettings | undefined} */
  const serverSettings = globalSettings.data;
  const { mutate: updateSettings, isPending } = useUpdateSettings();
  // Cedi amounts use the live rate from settings, never a made-up default.
  const liveRate = Number(serverSettings?.liveUsdToGhs);
  const rate = Number.isFinite(liveRate) && liveRate > 0 ? liveRate : null;

  const [form, setForm] = useState(/** @type {FeeForm} */ ({}));
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (serverSettings && Object.keys(form).length === 0) {
      setForm(formFromSettings(serverSettings));
    }
  }, [serverSettings]);

  function set(key, val) {
    setForm((f) => ({ ...f, [key]: val }));
    setDirty(true);
  }

  function handleSave() {
    const payload = {
      p2pFeePct: asPct(form.p2pFeePct),
      bankMargin: asPct(form.bankMargin),
      thirdPartyMargin: asPct(form.thirdPartyMargin),
      vendorShareUnder1k: asPct(form.vendorShareUnder1k),
      vendorShareOver1k: asPct(form.vendorShareOver1k),
      tierThreshold: parseFloat(form.tierThreshold),
      vendorMinCollateral: parseFloat(form.vendorMinCollateral),
      baseExitFeePct: asPct(form.baseExitFeePct),
      fiatWithdrawalFeePct: asPct(form.fiatWithdrawalFeePct),
      cryptoWithdrawalFeePct: asPct(form.cryptoWithdrawalFeePct),
      cryptoPlatformFeePct: asPct(form.cryptoPlatformFeePct),
    };
    updateSettings(payload, {
      onSuccess: () => { toast.success('Settings saved — applies to next transaction immediately'); setDirty(false); },
      onError: (e) => toast.error(e.message),
    });
  }

  const liveSettings = {
    p2pFeePct: asPct(form.p2pFeePct || 2),
    bankMargin: asPct(form.bankMargin || 3),
    thirdPartyMargin: asPct(form.thirdPartyMargin || 2),
    vendorShareUnder1k: asPct(form.vendorShareUnder1k || 40),
    vendorShareOver1k: asPct(form.vendorShareOver1k || 50),
    tierThreshold: form.tierThreshold || 1000,
    fiatWithdrawalFeePct: asPct(form.fiatWithdrawalFeePct || 2),
    cryptoWithdrawalFeePct: asPct(form.cryptoWithdrawalFeePct || 1),
    cryptoPlatformFeePct: asPct(String(form.cryptoPlatformFeePct || 0)),
  };

  const vendorUnder = parseFloat(String(form.vendorShareUnder1k || 0));
  const vendorOver = parseFloat(String(form.vendorShareOver1k || 0));

  if (isLoading) return <div className="text-ink-2 text-sm p-8 text-center">Loading settings…</div>;

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-xl font-bold text-[var(--f-text)]">Fee Engine</h1>
          <p className="text-sm text-ink-2 mt-1">Every value is fully adjustable. Changes apply to the very next transaction — no restart needed.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => { if (serverSettings) setForm(formFromSettings(serverSettings)); setDirty(false); }} className="border-line text-ink-2 hover:bg-[var(--f-surface-sunken)]">
            <RotateCcw className="w-3.5 h-3.5 mr-2" /> Reset
          </Button>
          {dirty && (
            <Button onClick={handleSave} disabled={isPending} className="bg-emerald-600 hover:bg-[var(--f-ok)] text-[var(--f-text)]">
              <Save className="w-3.5 h-3.5 mr-2" /> Save Changes
            </Button>
          )}
        </div>
      </div>

      {dirty && (
        <div className="bg-[var(--f-warn-bg)] border border-amber-500/30 rounded-xl p-3 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-[var(--f-warn)] flex-shrink-0" />
          <p className="text-xs text-amber-300">Unsaved changes — simulators already reflect your new values. Save to apply to live transactions.</p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-4">
          {/* P2P Fees */}
          <div className="bg-[var(--f-surface-raised)] border border-line rounded-xl p-5">
            <h2 className="text-sm font-semibold text-[var(--f-ok)] uppercase tracking-wide mb-1">P2P Trade Fees</h2>
            <p className="text-xs text-ink-3 mb-4">Charged to the buyer on every trade completion.</p>
            <SettingRow
              label="Base P2P Fee"
              description="Percentage of trade amount collected as platform fee"
              value={form.p2pFeePct || ''} onChange={(v) => set('p2pFeePct', v)}
              feeLab
              warning={parseFloat(form.p2pFeePct) > 5 ? 'High fee may discourage trades' : undefined}
            />
          </div>

          {/* Revenue Split */}
          <div className="bg-[var(--f-surface-raised)] border border-line rounded-xl p-5">
            <h2 className="text-sm font-semibold text-[var(--f-info)] uppercase tracking-wide mb-1">Revenue Split</h2>
            <p className="text-xs text-ink-3 mb-4">How the platform fee is divided. Admin share = 100% minus Vendor share.</p>
            <SettingRow
              label="Vendor Share (Under Threshold)"
              description={`Trades under $${form.tierThreshold || 1000} — Admin gets ${(100 - vendorUnder).toFixed(2)}%`}
              value={form.vendorShareUnder1k || ''} onChange={(v) => set('vendorShareUnder1k', v)}
              warning={vendorUnder < 30 ? 'Very low vendor share may discourage vendor participation' : undefined}
            />
            <SettingRow
              label="Vendor Share (Over Threshold)"
              description={`Trades at or over $${form.tierThreshold || 1000} — Admin gets ${(100 - vendorOver).toFixed(2)}%`}
              value={form.vendorShareOver1k || ''} onChange={(v) => set('vendorShareOver1k', v)}
            />
            <SettingRow
              label="Tier Threshold"
              description="USD amount above which the higher-value split applies"
              value={form.tierThreshold || ''} onChange={(v) => set('tierThreshold', v)}
              unit="USD" min={0} max={100000}
            />
            <SettingRow
              label="Vendor Min Collateral"
              description="Minimum trading pool balance required for a vendor to post an ad"
              value={form.vendorMinCollateral || ''} onChange={(v) => set('vendorMinCollateral', v)}
              unit="USD" min={0} max={100000}
            />
          </div>

          {/* Margins */}
          <div className="bg-[var(--f-surface-raised)] border border-line rounded-xl p-5">
            <h2 className="text-sm font-semibold text-[var(--f-tint-color)] uppercase tracking-wide mb-1">Payment Rail Margins</h2>
            <p className="text-xs text-ink-3 mb-4">Spread added on top of oracle rate per payment method.</p>
            <SettingRow label="Bank Transfer Margin" description="Applied when payment method is bank transfer" value={form.bankMargin || ''} onChange={(v) => set('bankMargin', v)} />
            <SettingRow label="3rd Party Margin" description="Applied for CashApp, PayPal, and similar" value={form.thirdPartyMargin || ''} onChange={(v) => set('thirdPartyMargin', v)} />
          </div>

          {/* Withdrawal and Exit Fees */}
          <div className="bg-[var(--f-surface-raised)] border border-line rounded-xl p-5">
            <h2 className="text-sm font-semibold text-[var(--f-warn)] uppercase tracking-wide mb-1">Withdrawal and Exit Fees</h2>
            <p className="text-xs text-ink-3 mb-4">Charged when users or vendors withdraw from the platform. All can be set to zero.</p>
            <SettingRow label="Fiat Withdrawal Fee" description="Fee on GHS withdrawals via MTN MoMo" value={form.fiatWithdrawalFeePct || ''} onChange={(v) => set('fiatWithdrawalFeePct', v)} />
            <SettingRow label="Crypto Gas Fee (network cost)" description="Covers blockchain gas — goes to SystemProfitFees" value={form.cryptoWithdrawalFeePct || ''} onChange={(v) => set('cryptoWithdrawalFeePct', v)}
              warning="The app does not read this value: the network charge is set in code from the network price (see the Fee Lab)." />
            <SettingRow
              label="Crypto Platform Fee (additional)"
              description="Extra platform revenue on crypto withdrawals, on top of gas. Set to 0 to charge only gas."
              value={form.cryptoPlatformFeePct || ''} onChange={(v) => set('cryptoPlatformFeePct', v)}
              warning={parseFloat(form.cryptoPlatformFeePct) > 0 ? 'Above 0% this breaks wallet withdrawals today: the profit log has no source for it. Keep it at 0% until that is fixed.' : undefined}
            />
            <SettingRow label="Exit Fee (P2P trade exit)" description="Charged when a user exits an active trade early" value={form.baseExitFeePct || ''} onChange={(v) => set('baseExitFeePct', v)} />
          </div>
        </div>

        {/* Calculators — sticky right column */}
        <div className="space-y-4 lg:sticky lg:top-0 self-start">
          <P2PCalculator settings={liveSettings} rate={rate} />
          <WithdrawalCalculator settings={liveSettings} rate={rate} />
        </div>
      </div>

      {/* Payment Methods Management */}
      <PaymentMethodsManager settings={serverSettings} onSave={(data) => updateSettings(data, { onSuccess: () => toast.success('Payment methods updated'), onError: (e) => toast.error(e.message) })} />

      {/* Projected Revenue Impact */}
      <ProjectedRevenue saved={serverSettings} draft={formToFractions(form)} />

      {/* Change History */}
      <ChangeHistory />
    </div>
  );
}


function PaymentMethodsManager({ settings, onSave }) {
  const [methods, setMethods] = useState([]);
  const [fees, setFees] = useState({});
  const [editingMethod, setEditingMethod] = useState(null);
  const [removeKey, setRemoveKey] = useState(null);

  const [newMethod, setNewMethod] = useState(null);

  useEffect(() => {
    if (settings) {
      const m = typeof settings.supportedPaymentMethods === 'string'
        ? JSON.parse(settings.supportedPaymentMethods)
        : (settings.supportedPaymentMethods || []);
      setMethods(m);

      const f = typeof settings.feeByPaymentMethod === 'string'
        ? JSON.parse(settings.feeByPaymentMethod)
        : (settings.feeByPaymentMethod || {});
      setFees(f);
    }
  }, [settings]);

  const riskColors = { LOW: 'text-[var(--f-ok)] bg-[var(--f-ok)]/15', MEDIUM: 'text-[var(--f-warn)] bg-[var(--f-warn)]/15', HIGH: 'text-[var(--f-bad)] bg-[var(--f-bad)]/15' };

  function saveAll(updatedMethods, updatedFees) {
    onSave({
      supportedPaymentMethods: updatedMethods,
      feeByPaymentMethod: updatedFees,
    });
  }

  function handleFeeChange(key, value) {
    const updated = { ...fees, [key]: parseFloat(value) / 100 };
    setFees(updated);
    saveAll(methods, updated);
  }

  function handleRemoveMethod(key) {
    setRemoveKey(key);
  }

  function confirmRemoveMethod() {
    const key = removeKey;
    const updated = methods.filter(m => m.key !== key);
    const updatedFees = { ...fees };
    // A Fee Lab method's rate stays (it is published from the Fee Lab and
    // harmless without the method); other rates go with their method.
    if (!FEE_LAB_P2P_METHODS.has(key)) delete updatedFees[key];
    setMethods(updated);
    setFees(updatedFees);
    saveAll(updated, updatedFees);
    setRemoveKey(null);
  }

  function handleAddMethod() {
    setNewMethod({ key: '', label: '', riskLevel: 'MEDIUM', requiredFields: [{ name: '', label: '', type: 'text', placeholder: '' }] });
  }

  function handleSaveNewMethod() {
    if (!newMethod.key || !newMethod.label) { toast.error('Key and label are required'); return; }
    const key = newMethod.key.toUpperCase().replace(/[\s-]/g, '_');
    const updated = [...methods, { ...newMethod, key }];
    const updatedFees = { ...fees, [key]: 0.02 };
    setMethods(updated);
    setFees(updatedFees);
    setNewMethod(null);
    saveAll(updated, updatedFees);
  }

  return (
    <div className="bg-[var(--f-surface-raised)] border border-line rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-cyan-400 uppercase tracking-wide">Payment Methods & Per-Method Fees</h2>
          <p className="text-xs text-ink-3 mt-1">Define which payment methods vendors can use. Rates for the main methods are published from the <Link to="/fee-lab" className="underline">Fee Lab</Link>; a new method's rate can be set here.</p>
        </div>
        <Button size="sm" onClick={handleAddMethod} className="bg-cyan-600 hover:bg-cyan-500 text-[var(--f-text)] h-8">
          + Add Method
        </Button>
      </div>

      <div className="space-y-2">
        {methods.map((m) => (
          <div key={m.key} className="flex items-center gap-3 bg-[var(--f-surface-sunken)] rounded-lg p-3">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-[var(--f-text)]">{m.label}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full ${riskColors[m.riskLevel] || riskColors.MEDIUM}`}>{m.riskLevel}</span>
              </div>
              <p className="text-xs text-ink-3 mt-0.5">
                Fields: {m.requiredFields?.map(f => f.label).join(', ') || 'None'}
              </p>
            </div>
            <div className="flex items-center gap-2 w-24">
              <Input
                type="number"
                step="0.1"
                min="0"
                max="100"
                value={((fees[m.key] || 0) * 100).toFixed(1)}
                disabled={FEE_LAB_P2P_METHODS.has(m.key)}
                title={FEE_LAB_P2P_METHODS.has(m.key) ? 'Published from the Fee Lab' : undefined}
                onChange={(e) => handleFeeChange(m.key, e.target.value)}
                className="bg-line border-line-bright text-[var(--f-text)] text-sm text-right h-8"
              />
              <span className="text-xs text-ink-2">%</span>
            </div>
            <button onClick={() => handleRemoveMethod(m.key)} className="text-[var(--f-bad)] hover:text-red-300 text-xs px-2">✕</button>
          </div>
        ))}
      </div>

      {newMethod && (
        <div className="bg-[var(--f-surface-sunken)] border border-cyan-500/30 rounded-xl p-4 space-y-3">
          <p className="text-sm font-medium text-cyan-400">Add New Payment Method</p>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-ink-2">Key (e.g. APPLE_PAY)</label>
              <Input value={newMethod.key} onChange={(e) => setNewMethod({ ...newMethod, key: e.target.value })} className="bg-line border-line-bright text-[var(--f-text)] mt-1" />
            </div>
            <div>
              <label className="text-xs text-ink-2">Display Label</label>
              <Input value={newMethod.label} onChange={(e) => setNewMethod({ ...newMethod, label: e.target.value })} className="bg-line border-line-bright text-[var(--f-text)] mt-1" />
            </div>
            <div>
              <label className="text-xs text-ink-2">Risk Level</label>
              <select value={newMethod.riskLevel} onChange={(e) => setNewMethod({ ...newMethod, riskLevel: e.target.value })} className="w-full bg-line border border-line-bright rounded-lg px-3 py-2 text-sm text-[var(--f-text)] mt-1">
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH</option>
              </select>
            </div>
          </div>
          <div>
            <label className="text-xs text-ink-2">Required Fields (what vendors must provide)</label>
            {newMethod.requiredFields.map((f, i) => (
              <div key={i} className="grid grid-cols-4 gap-2 mt-2">
                <Input placeholder="Field name" value={f.name} onChange={(e) => { const rf = [...newMethod.requiredFields]; rf[i] = { ...rf[i], name: e.target.value }; setNewMethod({ ...newMethod, requiredFields: rf }); }} className="bg-line border-line-bright text-[var(--f-text)] text-xs" />
                <Input placeholder="Label" value={f.label} onChange={(e) => { const rf = [...newMethod.requiredFields]; rf[i] = { ...rf[i], label: e.target.value }; setNewMethod({ ...newMethod, requiredFields: rf }); }} className="bg-line border-line-bright text-[var(--f-text)] text-xs" />
                <select value={f.type} onChange={(e) => { const rf = [...newMethod.requiredFields]; rf[i] = { ...rf[i], type: e.target.value }; setNewMethod({ ...newMethod, requiredFields: rf }); }} className="bg-line border border-line-bright rounded-lg px-2 text-xs text-[var(--f-text)]">
                  <option value="text">Text</option>
                  <option value="email">Email</option>
                  <option value="phone">Phone</option>
                </select>
                <Input placeholder="Placeholder" value={f.placeholder} onChange={(e) => { const rf = [...newMethod.requiredFields]; rf[i] = { ...rf[i], placeholder: e.target.value }; setNewMethod({ ...newMethod, requiredFields: rf }); }} className="bg-line border-line-bright text-[var(--f-text)] text-xs" />
              </div>
            ))}
            <Button size="sm" variant="ghost" onClick={() => setNewMethod({ ...newMethod, requiredFields: [...newMethod.requiredFields, { name: '', label: '', type: 'text', placeholder: '' }] })} className="text-cyan-400 text-xs mt-2">+ Add Field</Button>
          </div>
          <div className="flex gap-2 pt-2">
            <Button size="sm" onClick={handleSaveNewMethod} className="bg-cyan-600 hover:bg-cyan-500 text-[var(--f-text)]">Save Method</Button>
            <Button size="sm" variant="ghost" onClick={() => setNewMethod(null)} className="text-ink-2">Cancel</Button>
          </div>
        </div>
      )}
      <ConfirmDestructive
        open={!!removeKey}
        title="Remove Payout Method"
        body={removeKey ? `Remove ${removeKey}? Vendors with this method will need to update their accounts.` : ''}
        confirmLabel="Remove"
        loading={false}
        onConfirm={confirmRemoveMethod}
        onClose={() => setRemoveKey(null)}
      />
    </div>
  );
}
