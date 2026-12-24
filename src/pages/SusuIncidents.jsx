import { useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Siren, RefreshCw, CheckCircle, Snowflake, ShieldAlert, ArrowDownToLine, BellRing } from '@/components/icons';
import { toast } from 'sonner';
import api from '@/lib/api';
import { usdcOn } from '@/lib/cryptoScope';
import { useAcknowledgeIncident } from '@/lib/useAdminData';
import { readWarRoomAlerts, alertState, alertFreezesSusu, money } from '@/lib/readers/system';
import { Button, Card, Tag, Segmented } from '@/components/forge';
import { PageHead, StatCard, Empty, Failed } from '@/components/kit';
import { ResolveSusuDialog } from '@/components/system/ResolveSusuDialog';
import {
  SectionHead, fmtDateTime, capped, words, frozenSusuQuery, FROZEN_CAP, failMessage,
} from '@/components/system/parts';

const PAGE = 50;
const OPEN_CAP = 100;

const ALERT_META = {
  ADMIN_DEFAULT: { label: 'Susu admin defaulted', icon: ShieldAlert },
  MASS_DEFAULT_THRESHOLD: { label: 'Many members defaulted at once', icon: Siren },
  ESCROW_DIVERSION: { label: 'Payout diverted to the treasury', icon: ArrowDownToLine },
  VOUCH_SLASH_TX_FAILURE: { label: 'Voucher slash failed', icon: ShieldAlert },
};

// The server filters on acknowledgement only: "acknowledged" includes the
// resolved incidents and the ones an admin has only acknowledged.
const FILTERS = [
  { value: 'open', label: 'Not acknowledged', ack: false },
  { value: 'ack', label: 'Acknowledged', ack: true },
  { value: 'all', label: 'All', ack: undefined },
];

/** @param {{ alert: NonNullable<ReturnType<typeof readWarRoomAlerts>>[number], groupName: string|null, onResolve: (a: any) => void }} props */
function IncidentCard({ alert, groupName, onResolve }) {
  const meta = ALERT_META[alert.alertType] || { label: words(alert.alertType), icon: Siren };
  const Icon = meta.icon;
  const ack = useAcknowledgeIncident();
  const state = alertState(alert);
  const canDecide = state !== 'RESOLVED' && alertFreezesSusu(alert.alertType);

  return (
    <div className="f-card" style={{ padding: '16px 20px' }}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="i-stat__icon" style={{ flex: 'none', margin: 0 }}><Icon size={16} strokeWidth={1.75} aria-hidden /></span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="i-h3">{meta.label}</span>
              <Tag tone={state === 'RESOLVED' ? 'ok' : state === 'ACKNOWLEDGED' ? 'warn' : 'bad'}>
                {state === 'RESOLVED' ? `Resolved: ${words(alert.resolution).toLowerCase()}` : state === 'ACKNOWLEDGED' ? 'Acknowledged' : 'Not acknowledged'}
              </Tag>
            </div>
            {alert.summary && <p className="i-text" style={{ margin: '4px 0 0' }}>{alert.summary}</p>}
            {alert.alertType === 'ESCROW_DIVERSION' && alert.pooledUsdc != null && (
              <p className="i-text" style={{ margin: '4px 0 0' }}>{usdcOn() ? <span className="i-num">{money(alert.pooledUsdc, 'USDC')}</span> : 'The pool'} went to the treasury instead of the defaulted recipient.</p>
            )}
            <p className="i-small" style={{ margin: '6px 0 0' }}>
              {groupName ? <>{groupName} · </> : <>Susu <span className="i-code" style={{ color: 'var(--text-2)' }}>{alert.susuGroupId?.slice(0, 8) || '—'}</span> · </>}
              {alert.cycleNumber != null && <>cycle {alert.cycleNumber} · </>}
              {fmtDateTime(alert.createdAt)}
              {state === 'RESOLVED' && alert.resolvedAt && <> · resolved {fmtDateTime(alert.resolvedAt)}</>}
            </p>
          </div>
        </div>
        {state !== 'RESOLVED' && (
          <div className="flex shrink-0 gap-2">
            {state === 'OPEN' && (
              <Button size="sm" icon={CheckCircle} loading={ack.isPending}
                onClick={() => ack.mutate(alert.id, {
                  onSuccess: () => toast.success('Acknowledged.'),
                  onError: (e) => toast.error(e.message || 'The acknowledgement was not recorded.'),
                })}>
                Acknowledge
              </Button>
            )}
            {canDecide && (
              <Button size="sm" variant="danger" icon={Snowflake}
                onClick={() => onResolve({ alertId: alert.id, susu: { id: alert.susuGroupId, name: groupName || 'this Susu', frozenReason: alert.alertType } })}>
                Decide
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function SusuIncidents() {
  const [filter, setFilter] = useState('open');
  const [resolving, setResolving] = useState(/** @type {{ alertId: string, susu: any } | null} */ (null));
  const ack = FILTERS.find((f) => f.value === filter)?.ack;

  const list = useInfiniteQuery({
    queryKey: ['admin', 'susu-incidents', 'pages', filter],
    initialPageParam: /** @type {string|undefined} */ (undefined),
    queryFn: async ({ pageParam }) => {
      const rows = readWarRoomAlerts(await api.susuIncidents.page({ acknowledged: ack, take: PAGE, cursor: pageParam }));
      if (!rows) throw new Error('The server sent incidents this page could not read.');
      return rows;
    },
    getNextPageParam: (last) => (last.length === PAGE ? last[last.length - 1].id : undefined),
    refetchInterval: 20_000,
  });
  const open = useQuery({
    queryKey: ['admin', 'susu-incidents', 'open-count', OPEN_CAP],
    queryFn: async () => {
      const rows = readWarRoomAlerts(await api.susuIncidents.page({ acknowledged: false, take: OPEN_CAP }));
      if (!rows) throw new Error('The server sent incidents this page could not read.');
      return rows;
    },
    refetchInterval: 20_000,
  });
  const frozen = useQuery(frozenSusuQuery);
  // Group names come from the frozen list when the group is in it; otherwise
  // the card shows the group's id (the alert feed carries no name).
  const names = useMemo(() => new Map((frozen.data || []).map((s) => [s.id, s.name])), [frozen.data]);

  const rows = useMemo(() => (list.data?.pages || []).flat(), [list.data]);
  const filterLabel = FILTERS.find((f) => f.value === filter)?.label || '';

  return (
    <div className="space-y-6">
      <PageHead
        title="Incidents"
        lede="What the Susu circuit breaker and payout runs raised: acknowledge what you have seen, and decide on the groups it froze."
        actions={<Button icon={RefreshCw} onClick={() => { list.refetch(); open.refetch(); frozen.refetch(); }} loading={list.isFetching && !list.isLoading}>Refresh</Button>}
      />

      <div className="i-stat-row">
        <StatCard label="Not acknowledged" icon={BellRing}
          value={open.data ? capped(open.data.length, OPEN_CAP) : null}
          tone={open.data?.length ? 'stop' : 'neutral'} hint="Nobody has looked at these yet"
          loading={open.isLoading} failed={open.isError} />
        <StatCard label="Groups frozen" icon={Snowflake}
          value={frozen.data ? capped(frozen.data.length, FROZEN_CAP) : null}
          tone={frozen.data?.length ? 'stop' : 'neutral'} hint="Each waits on a resume or refund decision"
          loading={frozen.isLoading} failed={frozen.isError} />
      </div>

      <section className="i-section">
        <SectionHead title="Incidents" lede="Acknowledged includes the resolved incidents and the ones only acknowledged. Newest first."
          actions={<div className="max-w-full overflow-x-auto"><Segmented ariaLabel="Incident filter" options={FILTERS} value={filter} onChange={setFilter} /></div>} />

        {list.isLoading ? (
          <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="i-skel" style={{ height: 96, borderRadius: 'var(--r5)' }} />)}</div>
        ) : list.isError && !rows.length ? (
          <Card><Failed title="The incidents could not be loaded." body={failMessage(list.error, '')} onRetry={() => list.refetch()} /></Card>
        ) : rows.length === 0 ? (
          <Card>
            <Empty icon={Siren} title={filter === 'open' ? 'Nothing waiting to be acknowledged' : `No ${filterLabel.toLowerCase()} incidents`}
              body={filter === 'open' ? 'Every incident the server has raised has been acknowledged.' : undefined} />
          </Card>
        ) : (
          <>
            <div className="space-y-3">
              {rows.map((a) => (
                <IncidentCard key={a.id} alert={a} groupName={(a.susuGroupId && names.get(a.susuGroupId)) || null} onResolve={setResolving} />
              ))}
            </div>
            {list.isError && <Failed inline title={failMessage(list.error, 'The next page could not be loaded.')} onRetry={() => list.fetchNextPage()} />}
            {list.hasNextPage && (
              <div className="flex justify-center">
                <Button onClick={() => list.fetchNextPage()} loading={list.isFetchingNextPage}>Show more incidents</Button>
              </div>
            )}
          </>
        )}
      </section>

      <ResolveSusuDialog susu={resolving?.susu || null} alertId={resolving?.alertId} onClose={() => setResolving(null)} />
    </div>
  );
}
