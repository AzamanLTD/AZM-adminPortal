import { useQuery, useMutation } from '@tanstack/react-query';
import { Bot, Gift, Wallet, Receipt, Gauge, Zap, RefreshCw, TrendingUp } from '@/components/icons';
import { toast } from 'sonner';
import api from '@/lib/api';
import { readCfoInsights, readDiscountCandidates, readCfoAnalysis, money } from '@/lib/readers/system';
import { usdcOn } from '@/lib/cryptoScope';
import { Button, Tag, Skel, Card, CardHead, CardTitle, CardBody } from '@/components/forge';
import { PageHead, StatCard, Empty, Failed } from '@/components/kit';
import { SectionHead, failMessage, words } from '@/components/system/parts';

const SEVERITY_TONE = { INFO: 'ok', WARNING: 'warn', CRITICAL: 'bad' };

export default function AiOps() {
  // The worker counts running costs and the platform balance in USDC, and its
  // written report quotes them, so neither is shown while USDC is off.
  const usdc = usdcOn();
  // POST /api/admin/ai/cfo/analyze: runs the CFO worker once.
  const run = useMutation({
    mutationFn: async () => {
      const r = readCfoAnalysis(await api.aiOps.runCfoAnalysis());
      if (!r) throw new Error('The server answered in a shape this page could not read.');
      return r;
    },
    onSuccess: (r) => {
      if (r.analysis) toast.success('The CFO analysis finished.');
      else toast.error('The analysis ran but produced no report.');
    },
    onError: (e) => toast.error(e.message || 'The CFO analysis could not run.'),
  });

  // GET /api/admin/ai/cfo-insights (a bare { summary, recommendations }).
  const insights = useQuery({
    queryKey: ['ai', 'cfo-insights-read'],
    queryFn: async () => {
      const r = readCfoInsights(await api.aiOps.cfoInsights());
      if (!r) throw new Error('The server sent insights this page could not read.');
      return r;
    },
    retry: false,
  });

  // GET /api/admin/ai/discount-candidates (a bare array).
  const candidates = useQuery({
    queryKey: ['ai', 'discount-candidates-read'],
    queryFn: async () => {
      const r = readDiscountCandidates(await api.aiOps.discountCandidates());
      if (!r) throw new Error('The server sent candidates this page could not read.');
      return r;
    },
  });

  const a = run.data?.analysis;

  return (
    <div className="space-y-6">
      <PageHead
        title="AI operations"
        lede={usdc
          ? "Run the operational CFO's analysis of running costs and hot-wallet health, and read what the AI tools have found."
          : "Run the operational CFO's check of running costs, and read what the AI tools have found."}
        actions={<Button variant="primary" icon={Zap} loading={run.isPending} onClick={() => run.mutate()}>Run CFO analysis</Button>}
      />

      <section className="i-section" aria-labelledby="cfo-run">
        <SectionHead id="cfo-run" title="CFO analysis"
          lede={usdc ? 'The last seven days of operational expenses and the hot wallet, read by the language model. The worker also runs every hour on its own and sends its report as a notification to account #1 only.'
            : 'The last seven days of running costs, read by the language model. The server does not send the costs in cedis yet, so only its verdict is shown. The worker also runs every hour on its own.'} />
        {run.isPending ? (
          <div className="i-stat-row">{[0, 1, 2].map((i) => <StatCard key={i} label="…" loading />)}</div>
        ) : run.isError ? (
          <Failed inline title={failMessage(run.error, 'The CFO analysis could not run.')} onRetry={() => run.mutate()} />
        ) : run.data && !a ? (
          <Failed inline title="The analysis ran but produced no report. The worker stopped on an error and the server still answered success; its log has the error." onRetry={() => run.mutate()} />
        ) : a ? (
          <>
            <div className="i-stat-row">
              {usdc && <StatCard label="Expenses, last 7 days" icon={Receipt} value={money(a.totalExpenseUsdc, 'USDC')} hint="Operational costs recorded" />}
              <StatCard label={usdc ? 'Hot wallet' : 'Platform balance'} icon={Wallet} value={usdc ? money(a.hotWalletBalanceUsdc, 'USDC') : a.isBalanceCritical ? 'Low' : 'Not low'}
                tone={a.isBalanceCritical ? 'stop' : 'go'} hint={a.isBalanceCritical ? 'Below the alert threshold' : 'Above the alert threshold'} />
              <StatCard label="Severity" icon={Gauge} value={a.severity ? words(a.severity) : '—'}
                tone={a.severity === 'CRITICAL' ? 'stop' : a.severity === 'WARNING' ? 'hold' : 'neutral'} />
            </div>
            {usdc && <Card>
              <CardHead>
                <CardTitle>What the model wrote</CardTitle>
                {a.severity && <Tag tone={SEVERITY_TONE[a.severity] || 'neutral'}>{words(a.severity)}</Tag>}
              </CardHead>
              <CardBody className="space-y-4">
                <p className="i-text whitespace-pre-wrap" style={{ margin: 0 }}>{a.text || 'The model returned no text.'}</p>
                {a.expenseByService.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {a.expenseByService.map((e) => <Tag key={e.service} tone="neutral" dot={false}>{e.service}: <span className="i-num">{money(e.usdc, 'USDC')}</span></Tag>)}
                  </div>
                )}
              </CardBody>
            </Card>}
          </>
        ) : (
          <Card>
            <Empty icon={Bot} title="No analysis run from this page yet"
              body={usdc
                ? "Run it to see this week's running costs, the hot-wallet balance and the model's reading of them."
                : "Run it to see how serious the model thinks this week's running costs are."} />
          </Card>
        )}
      </section>

      <section className="i-section" aria-labelledby="cfo-insights">
        <SectionHead id="cfo-insights" title="CFO insights"
          actions={<Button size="sm" variant="ghost" icon={RefreshCw} aria-label="Load the insights again" onClick={() => insights.refetch()} loading={insights.isFetching} />} />
        {insights.isLoading ? <Skel h={96} /> : insights.isError ? (
          <Card>
            <Failed title="CFO insights are not available yet."
              body={`The server could not produce them: ${failMessage(insights.error, 'no reason given')}`}
              onRetry={() => insights.refetch()} />
          </Card>
        ) : insights.data && (
          <Card>
            <CardBody>
              <p className="i-text" style={{ margin: 0 }}>{insights.data.summary}</p>
              {insights.data.recommendations.length > 0 && (
                <div className="i-rows" style={{ marginTop: 12 }}>
                  {insights.data.recommendations.map((r) => (
                    <div key={r} className="i-row" style={{ minHeight: 0, alignItems: 'flex-start', justifyContent: 'flex-start' }}>
                      <TrendingUp size={16} strokeWidth={1.75} style={{ color: 'var(--text-3)', flex: 'none', marginTop: 2 }} aria-hidden />
                      <span className="i-text" style={{ minWidth: 0 }}>{r}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        )}
      </section>

      <section className="i-section" aria-labelledby="loyalty">
        <SectionHead id="loyalty" title="Loyalty discount candidates"
          lede="People the server marks as active traders. Approving a discount is not available yet: the server's approve route records nothing."
          actions={<Button size="sm" variant="ghost" icon={RefreshCw} aria-label="Load the candidates again" onClick={() => candidates.refetch()} loading={candidates.isFetching} />} />
        {candidates.isLoading ? <Skel h={96} /> : candidates.isError ? (
          <Failed inline title={failMessage(candidates.error, 'The candidates could not be loaded.')} onRetry={() => candidates.refetch()} />
        ) : candidates.data && candidates.data.length === 0 ? (
          <Card>
            <Empty icon={Gift} title="The server sent no candidates"
              body="Its candidate search is not working yet (it reads user fields that do not exist and answers an empty list when that fails), so this does not mean nobody qualifies." />
          </Card>
        ) : (
          <Card>
            <CardBody style={{ padding: '4px 20px' }}>
              <div className="i-rows">
                {(candidates.data || []).map((c) => (
                  <div key={c.userId} className="i-row">
                    <span className="f-avatar f-avatar--md">{(c.userName || '?').charAt(0).toUpperCase()}</span>
                    <div className="i-row__main">
                      <span className="i-row__title truncate">{c.userName}</span>
                      <span className="i-row__meta">{c.tradeCount ?? '—'} trades{c.reason ? ` · ${c.reason}` : ''}</span>
                    </div>
                  </div>
                ))}
              </div>
            </CardBody>
          </Card>
        )}
      </section>
    </div>
  );
}
