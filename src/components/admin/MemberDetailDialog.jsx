// A Susu member, as the operator sees them: identity (the ID number is
// decrypted for this view), Proof of Residency, and their strike and default
// history across every Susu. Only Susu groups opens it.
// GET /api/admin/susu/members/:userId (read by readSusuMember).
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, TrendingDown, Hand, FileText, Eye, Link2Off } from '@/components/icons';
import api from '@/lib/api';
import { usdcOn } from '@/lib/cryptoScope';
import { readSusuMember, money } from '@/lib/readers/system';
import { safeUrl } from '@/lib/safeUrl';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, Tag, Skel } from '@/components/forge';
import { Failed } from '@/components/kit';
import { fmtDate, words, failMessage } from '@/components/system/parts';

const KYC_TONE = { VERIFIED: 'ok', PENDING: 'warn', REJECTED: 'bad', UNVERIFIED: 'neutral' };
const POR_TONE = { VERIFIED: 'ok', PENDING_REVIEW: 'warn', REJECTED: 'bad', EXPIRED: 'warn', NOT_SUBMITTED: 'neutral' };

/** A figure about the member, in a quiet well. @param {{ label: string, value: import('react').ReactNode }} props */
function Fact({ label, value }) {
  return (
    <div className="i-well" style={{ padding: '10px 14px', minWidth: 0 }}>
      <p className="i-small" style={{ margin: 0 }}>{label}</p>
      <p className="i-num" style={{ margin: '2px 0 0', font: '600 15px/1.35 var(--font)', color: 'var(--text)', overflowWrap: 'anywhere' }}>{value}</p>
    </div>
  );
}

/** @param {{ icon: any, title: string, count?: number, children: import('react').ReactNode }} props */
function Part({ icon: Icon, title, count, children }) {
  return (
    <div className="grid gap-1">
      <div className="flex items-center gap-2">
        <Icon size={16} strokeWidth={1.75} style={{ color: 'var(--text-3)' }} aria-hidden />
        <h4 className="i-h3">{title}</h4>
        {count != null && <span className="i-count">{count}</span>}
      </div>
      {children}
    </div>
  );
}

/** One line of a history: what happened, its detail, and when. */
const Row = ({ title, meta, end }) => (
  <div className="i-row" style={{ minHeight: 48, padding: '10px 0' }}>
    <div className="i-row__main">
      <span className="i-row__title">{title}</span>
      {meta && <span className="i-row__meta">{meta}</span>}
    </div>
    {end && <div className="i-row__end i-small">{end}</div>}
  </div>
);
/** @param {{ children: import('react').ReactNode }} props */
const None = ({ children }) => <p className="i-small" style={{ margin: '4px 0 0' }}>{children}</p>;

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

        {q.isLoading && <div className="grid gap-2"><Skel h={14} w="50%" /><Skel h={90} /></div>}
        {q.isError && <Failed inline title={failMessage(q.error, 'This member could not be loaded.')} onRetry={() => q.refetch()} />}

        {u && h && (
          <div className="i-stack" style={{ gap: 20 }}>
            <div className="flex flex-wrap items-center gap-2">
              <Tag tone={KYC_TONE[u.kycStatus] || 'neutral'}>KYC {words(u.kycStatus).toLowerCase()}</Tag>
              <Tag tone={POR_TONE[u.proofOfResidencyStatus] || 'neutral'}>Residency {words(u.proofOfResidencyStatus).toLowerCase()}</Tag>
              {u.banStatus && u.banStatus !== 'ACTIVE' && <Tag tone="bad">{words(u.banStatus)}</Tag>}
            </div>

            <div className="grid gap-3" style={{ padding: 16, borderRadius: 'var(--r4)', border: '1px solid var(--line)' }}>
              <div className="i-banner i-banner--hold" style={{ padding: '10px 12px' }}>
                <Eye size={16} strokeWidth={1.75} />
                <div className="i-banner__body">Identity, decrypted for this view</div>
              </div>
              <dl className="i-kv">
                <dt>Legal name</dt>
                <dd>{u.legalName || '—'}</dd>
                <dt>ID type</dt>
                <dd>{words(u.idType)}</dd>
                <dt>ID number</dt>
                <dd>{u.idNumber
                  ? <span className="i-code" style={{ color: 'var(--text-2)' }}>{u.idNumber}</span>
                  : (u.idNumberOnFile ? 'On file, but it could not be decrypted' : 'Not on file')}</dd>
              </dl>
              {(u.idImageFront || u.idImageBack || u.proofOfResidencyUrl) && (
                <div className="flex flex-wrap items-center gap-2">
                  {[['ID front', u.idImageFront], ['ID back', u.idImageBack], ['Residency document', u.proofOfResidencyUrl]]
                    .filter(([, href]) => href)
                    .map(([label, raw]) => {
                      const href = safeUrl(raw);
                      return href
                        ? <a key={label} href={href} target="_blank" rel="noopener noreferrer" className="f-btn f-btn--sm">{label}</a>
                        : (
                          <span key={label} role="status" className="i-small inline-flex items-center gap-1.5" style={{ color: 'var(--stop)' }}>
                            <Link2Off size={16} strokeWidth={1.75} aria-hidden />
                            {`${label}: not opened, its link is not a web address`}
                          </span>
                        );
                    })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Fact label="Trust rating" value={u.trustRating ?? '—'} />
              <Fact label="Strikes" value={u.strikeCount ?? '—'} />
              <Fact label="Defaults" value={h.defaultCount ?? '—'} />
              <Fact label="AZM points" value={u.azmBalance == null ? '—' : u.azmBalance.toLocaleString(undefined, { maximumFractionDigits: 0 })} />
            </div>

            <Part icon={FileText} title="Susu memberships" count={h.memberships.length}>
              {h.memberships.length === 0 ? <None>Not a member of any Susu.</None> : (
                <div className="i-rows">
                  {h.memberships.map((m) => (
                    <div key={m.susuMemberId} className="i-row" style={{ minHeight: 48, padding: '10px 0' }}>
                      <div className="i-row__main"><span className="i-row__title">{m.susuName}</span></div>
                      <div className="i-row__end">
                        <Tag tone="neutral" dot={false}>Slot {m.payoutSlot ?? '—'}</Tag>
                        <Tag tone={m.memberStatus === 'DEFAULTED' ? 'bad' : m.memberStatus === 'ACTIVE' ? 'ok' : 'neutral'}>{words(m.memberStatus)}</Tag>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Part>

            <Part icon={AlertTriangle} title="Seizures" count={h.seizures.length}>
              {h.seizures.length === 0 ? <None>Nothing seized.</None> : (
                <div className="i-rows">
                  {h.seizures.map((s) => (
                    <Row key={s.id}
                      title={usdcOn() ? <span className="i-num">{money(s.seizedUsdc, 'USDC')} seized</span> : 'Money seized'}
                      meta={usdcOn() ? <span className="i-num">Short {money(s.shortfallUsdc, 'USDC')}</span> : 'The server does not send the amount in cedis yet.'}
                      end={fmtDate(s.at)} />
                  ))}
                </div>
              )}
            </Part>

            <Part icon={TrendingDown} title="Slashes to their voucher, for their defaults" count={h.slashesReceived.length}>
              {h.slashesReceived.length === 0 ? <None>None.</None> : (
                <div className="i-rows">
                  {h.slashesReceived.map((s) => (
                    <Row key={s.id}
                      title={<span className="i-num">−{s.azmDeducted?.toLocaleString(undefined, { maximumFractionDigits: 0 }) ?? '—'} AZM</span>}
                      meta={s.voucherId != null ? `Voucher #${s.voucherId}` : 'No voucher'}
                      end={fmtDate(s.at)} />
                  ))}
                </div>
              )}
            </Part>

            <Part icon={Hand} title="Slashes they took as a voucher" count={h.slashesIssued.length}>
              {h.slashesIssued.length === 0 ? <None>None.</None> : (
                <div className="i-rows">
                  {h.slashesIssued.map((s) => (
                    <Row key={s.id}
                      title={<span className="i-num">−{s.azmDeducted?.toLocaleString(undefined, { maximumFractionDigits: 0 }) ?? '—'} AZM</span>}
                      meta={`For user #${s.vouchedUserId ?? '—'}`}
                      end={<span className="i-num">Trust {s.trustRatingBefore ?? '—'} → {s.trustRatingAfter ?? '—'}</span>} />
                  ))}
                </div>
              )}
            </Part>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
