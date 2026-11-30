import { useQuery, useMutation } from '@tanstack/react-query';
import { Bot, Brain, Gift, Wallet, Receipt, Gauge, Zap, RefreshCw, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/lib/api';
import { readCfoInsights, readDiscountCandidates, readCfoAnalysis, money } from '@/lib/readers/system';
import { Button, Tag, Skel, Card } from '@/components/forge';
import { PageHead, StatCard, Empty, Failed } from '@/components/kit';
import { SectionHead, failMessage, words } from '@/components/system/parts';

const SEVERITY_TONE = { INFO: 'ok', WARNING: 'warn', CRITICAL: 'bad' };

export default function AiOps() {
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
        title="AI Operations"
        lede="Run the operational CFO's analysis of running costs and hot-wallet health, and read what the AI tools have found."
        actions={<Button variant="primary" icon={Zap} loading={run.isPending} onClick={() => run.mutate()}>Run CFO analysis</Button>}
      />

      <section className="i-section" aria-labelledby="cfo-run">
        <SectionHead id="cfo-run" title="CFO analysis"
          lede="The last seven days of operational expenses and the hot wallet, read by the language model. The worker also runs every hour on its own and sends its report as a notification to account #1 only." />
        {run.isPending ? (
          <div className="i-stat-row">{[0, 1, 2].map((i) => <StatCard key={i} label="…" loading />)}</div>
        ) : run.isError ? (
          <Failed inline title={failMessage(run.error, 'The CFO analysis could not run.')} onRetry={() => run.mutate()} />
        ) : run.data && !a ? (
          <Failed inline title="The analysis ran but produced no report. The worker stopped on an error and the server still answered success; its log has the error." onRetry={() => run.mutate()} />
        ) : a ? (
          <>
            <div className="i-stat-row">
              <StatCard label="Expenses, last 7 days" icon={Receipt} value={money(a.totalExpenseUsdc, 'USDC')} hint="Operational costs recorded" />
              <StatCard label="Hot wallet" icon={Wallet} value={money(a.hotWalletBalanceUsdc, 'USDC')}
                tone={a.isBalanceCritical ? 'stop' : 'go'} hint={a.isBalanceCritical ? 'Below the alert threshold' : 'Above the alert threshold'} />
              <StatCard label="Severity" icon={Gauge} value={a.severity ? words(a.severity) : '—'}
                tone={a.severity === 'CRITICAL' ? 'stop' : a.severity === 'WARNING' ? 'hold' : 'neutral'} />
            </div>
            <Card className="space-y-3 p-4">
              <div className="flex items-center gap-2">
                <Brain className="h-4 w-4" style={{ color: 'var(--accent-ink)' }} />
                <span className="text-sm font-semibold" style={{ color: 'var(--text)' }}>What the model wrote</span>
                {a.severity && <Tag tone={SEVERITY_TONE[a.severity] || 'neutral'}>{words(a.severity)}</Tag>}
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed" style={{ color: 'var(--text-2)' }}>{a.text || 'The model returned no text.'}</p>
              {a.expenseByService.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {a.expenseByService.map((e) => <Tag key={e.service} tone="neutral" dot={false}>{e.service}: {money(e.usdc, 'USDC')}</Tag>)}
                </div>
              )}
            </Card>
          </>
        ) : (
          <Empty icon={Bot} title="No analysis run from this page yet"
            body="Run it to see this week's running costs, the hot-wallet balance and the model's reading of them." />
        )}
      </section>

      <section className="i-section" aria-labelledby="cfo-insights">
        <SectionHead id="cfo-insights" title="CFO insights"
          actions={<Button size="sm" variant="ghost" icon={RefreshCw} aria-label="Load the insights again" onClick={() => insights.refetch()} loading={insights.isFetching} />} />
        {insights.isLoading ? <Skel h={72} /> : insights.isError ? (
          <Failed title="CFO insights are not available yet."
            body={`The server could not produce them: ${failMessage(insights.error, 'no reason given')}`}
            onRetry={() => insights.refetch()} />
        ) : insights.data && (
          <Card className="space-y-3 p-4">
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-2)' }}>{insights.data.summary}</p>
            {insights.data.recommendations.map((r) => (
              <div key={r} className="flex items-start gap-2 rounded-lg p-2.5 text-xs" style={{ background: 'var(--surface-sunk)', color: 'var(--text-2)' }}>
                <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-ink)' }} /> {r}
              </div>
            ))}
          </Card>
        )}
      </section>

      <section className="i-section" aria-labelledby="loyalty">
        <SectionHead id="loyalty" title="Loyalty discount candidates"
          lede="People the server marks as active traders. Approving a discount is not available yet: the server's approve route records nothing."
          actions={<Button size="sm" variant="ghost" icon={RefreshCw} aria-label="Load the candidates again" onClick={() => candidates.refetch()} loading={candidates.isFetching} />} />
        {candidates.isLoading ? <Skel h={72} /> : candidates.isError ? (
          <Failed inline title={failMessage(candidates.error, 'The candidates could not be loaded.')} onRetry={() => candidates.refetch()} />
        ) : candidates.data && candidates.data.length === 0 ? (
          <Empty icon={Gift} title="The server sent no candidates"
            body="Its candidate search is not working yet (it reads user fields that do not exist and answers an empty list when that fails), so this does not mean nobody qualifies." />
        ) : (
          <div className="space-y-2">
            {(candidates.data || []).map((c) => (
              <div key={c.userId} className="flex items-center gap-3 rounded-lg p-3" style={{ background: 'var(--surface-sunk)' }}>
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold" style={{ background: 'var(--accent-soft)', color: 'var(--accent-ink)' }}>
                  {(c.userName || '?').charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium" style={{ color: 'var(--text)' }}>{c.userName}</p>
                  <p className="text-xs" style={{ color: 'var(--text-2)' }}>{c.tradeCount ?? '—'} trades{c.reason ? ` · ${c.reason}` : ''}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
