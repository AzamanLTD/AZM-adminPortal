// A Susu member, as the operator sees them: identity (the ID number is
// decrypted for this view), Proof of Residency, and their strike and default
// history across every Susu. Only Susu Groups opens it.
// GET /api/admin/susu/members/:userId (read by readSusuMember).
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, TrendingDown, Hand, FileText, Eye } from 'lucide-react';
import api from '@/lib/api';
import { readSusuMember, money } from '@/lib/readers/system';
import { safeUrl } from '@/lib/safeUrl';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, Tag, Skel } from '@/components/forge';
import { Failed } from '@/components/kit';
import { fmtDate, words, failMessage } from '@/components/system/parts';

const KYC_TONE = { VERIFIED: 'ok', PENDING: 'warn', REJECTED: 'bad', UNVERIFIED: 'neutral' };
const POR_TONE = { VERIFIED: 'ok', PENDING_REVIEW: 'warn', REJECTED: 'bad', EXPIRED: 'warn', NOT_SUBMITTED: 'neutral' };

/** @param {{ label: string, value: import('react').ReactNode, tone?: string }} props */
function Fact({ label, value, tone }) {
  return (
    <div className="rounded-lg px-3 py-2" style={{ background: 'var(--surface-sunk)' }}>
      <p className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-3)' }}>{label}</p>
      <p className="text-sm font-semibold" style={{ color: tone ? `var(--${tone})` : 'var(--text)' }}>{value}</p>
    </div>
  );
}

/** @param {{ icon: any, title: string, count?: number, children: import('react').ReactNode }} props */
function Part({ icon: Icon, title, count, children }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Icon className="h-3.5 w-3.5" style={{ color: 'var(--text-2)' }} />
        <h4 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-2)' }}>{title}</h4>
        {count != null && <span className="text-xs" style={{ color: 'var(--text-3)' }}>({count})</span>}
      </div>
      {children}
    </div>
  );
}

const Row = ({ children }) => (
  <div className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-xs" style={{ background: 'var(--surface-sunk)', color: 'var(--text-2)' }}>{children}</div>
);
/** @param {{ children: import('react').ReactNode }} props */
const None = ({ children }) => <p className="text-xs" style={{ color: 'var(--text-3)' }}>{children}</p>;

/** @param {{ userId: number|null, open: boolean, onOpenChange: (open: boolean) => void }} props */
export default function MemberDetailDialog({ userId, open, onOpenChange }) {
  const q = useQuery({
    queryKey: ['admin', 'susu', 'member-read', userId],
    enabled: open && userId != null,
    queryFn: async () => {
      const m = readSusuMember(await api.susuAdmin.member(userId));
      if (!m) throw new Error('The server sent a member this page could not read.');
      return m;
    },
  });
  const u = q.data?.user;
  const h = q.data?.history;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{u ? (u.displayName || u.username) : 'Member'}</DialogTitle>
          {u && <DialogDescription>@{u.username}{u.email ? ` · ${u.email}` : ''}{u.phoneNumber ? ` · ${u.phoneNumber}` : ''}</DialogDescription>}
        </DialogHeader>

        {q.isLoading && <div className="space-y-2"><Skel h={14} w="50%" /><Skel h={90} /></div>}
        {q.isError && <Failed inline title={failMessage(q.error, 'This member could not be loaded.')} onRetry={() => q.refetch()} />}

        {u && h && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Tag tone={KYC_TONE[u.kycStatus] || 'neutral'}>KYC {words(u.kycStatus).toLowerCase()}</Tag>
              <Tag tone={POR_TONE[u.proofOfResidencyStatus] || 'neutral'}>Residency {words(u.proofOfResidencyStatus).toLowerCase()}</Tag>
              {u.banStatus && u.banStatus !== 'ACTIVE' && <Tag tone="bad">{words(u.banStatus)}</Tag>}
            </div>

            <div className="space-y-3 rounded-xl border p-4" style={{ borderColor: 'var(--hold)' }}>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--hold)' }}>
                <Eye className="h-3.5 w-3.5" /> Identity, decrypted for this view
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Fact label="Legal name" value={u.legalName || '—'} />
                <Fact label="ID type" value={u.idType || '—'} />
                <div className="col-span-2">
                  <Fact label="ID number" value={<span className="font-mono">{u.idNumber || (u.idNumberOnFile ? 'On file, but it could not be decrypted' : 'Not on file')}</span>} />
                </div>
              </div>
              {(u.idImageFront || u.idImageBack || u.proofOfResidencyUrl) && (
                <div className="flex flex-wrap gap-2">
                  {[['ID front', u.idImageFront], ['ID back', u.idImageBack], ['Residency document', u.proofOfResidencyUrl]]
                    .filter(([, href]) => href)
                    .map(([label, raw]) => {
                      const href = safeUrl(raw);
                      return href
                        ? <a key={label} href={href} target="_blank" rel="noopener noreferrer" className="f-btn f-btn--sm">{label}</a>
                        : <span key={label} role="status" className="text-xs" style={{ color: 'var(--stop)' }}>{`${label}: not opened, its link is not a web address`}</span>;
                    })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Fact label="Trust rating" value={u.trustRating ?? '—'}
                tone={u.trustRating == null ? undefined : u.trustRating >= 80 ? 'go' : u.trustRating >= 40 ? 'hold' : 'stop'} />
              <Fact label="Strikes" value={u.strikeCount ?? '—'} tone={u.strikeCount ? 'stop' : undefined} />
              <Fact label="Defaults" value={h.defaultCount ?? '—'} tone={h.defaultCount ? 'stop' : undefined} />
              <Fact label="AZM points" value={u.azmBalance == null ? '—' : u.azmBalance.toLocaleString(undefined, { maximumFractionDigits: 0 })} />
            </div>

            <Part icon={FileText} title="Susu memberships" count={h.memberships.length}>
              {h.memberships.length === 0 ? <None>Not a member of any Susu.</None> : h.memberships.map((m) => (
                <Row key={m.susuMemberId}>
                  <span className="truncate">{m.susuName}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    <Tag tone="neutral" dot={false}>slot {m.payoutSlot ?? '—'}</Tag>
                    <Tag tone={m.memberStatus === 'DEFAULTED' ? 'bad' : m.memberStatus === 'ACTIVE' ? 'ok' : 'neutral'}>{words(m.memberStatus)}</Tag>
                  </span>
                </Row>
              ))}
            </Part>

            <Part icon={AlertTriangle} title="Seizures" count={h.seizures.length}>
              {h.seizures.length === 0 ? <None>Nothing seized.</None> : h.seizures.map((s) => (
                <Row key={s.id}>
                  <span className="font-medium" style={{ color: 'var(--stop)' }}>{money(s.seizedUsdc, 'USDC')} seized</span>
                  <span>short {money(s.shortfallUsdc, 'USDC')}</span>
                  <span style={{ color: 'var(--text-3)' }}>{fmtDate(s.at)}</span>
                </Row>
              ))}
            </Part>

            <Part icon={TrendingDown} title="Slashes to their voucher, for their defaults" count={h.slashesReceived.length}>
              {h.slashesReceived.length === 0 ? <None>None.</None> : h.slashesReceived.map((s) => (
                <Row key={s.id}>
                  <span>{s.voucherId != null ? `voucher #${s.voucherId}` : 'no voucher'}</span>
                  <span className="font-medium" style={{ color: 'var(--stop)' }}>−{s.azmDeducted?.toLocaleString(undefined, { maximumFractionDigits: 0 }) ?? '—'} AZM</span>
                  <span style={{ color: 'var(--text-3)' }}>{fmtDate(s.at)}</span>
                </Row>
              ))}
            </Part>

            <Part icon={Hand} title="Slashes they took as a voucher" count={h.slashesIssued.length}>
              {h.slashesIssued.length === 0 ? <None>None.</None> : h.slashesIssued.map((s) => (
                <Row key={s.id}>
                  <span>for user #{s.vouchedUserId ?? '—'}</span>
                  <span className="font-medium" style={{ color: 'var(--stop)' }}>−{s.azmDeducted?.toLocaleString(undefined, { maximumFractionDigits: 0 }) ?? '—'} AZM</span>
                  <span style={{ color: 'var(--text-3)' }}>trust {s.trustRatingBefore ?? '—'} → {s.trustRatingAfter ?? '—'}</span>
                </Row>
              ))}
            </Part>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
