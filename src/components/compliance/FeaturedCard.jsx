// Whether a business is featured in the app's marketplace, and until when.
//
//   PUT /api/admin/businesses/:bizId/featured   business.manage, audited
//
// The app shows a business as featured while the flag is on and its last day
// is not over. The card says what the server last stored.
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { businesses as bizApi } from '@/lib/api';
import { Star } from '@/components/icons';
import { Button, Card, CardBody, Field, Input, Tag } from '@/components/forge';
import { DecisionDialog } from './DecisionDialog';

const day = (/** @type {string} */ iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** How it stands now. @param {boolean | null} featured @param {string | null} until */
export function featuredState(featured, until, now = Date.now()) {
  if (featured === null) return { tone: 'neutral', tag: '—', text: 'The server did not say whether this business is featured.', on: false };
  if (!featured) return { tone: 'neutral', tag: 'Not featured', text: 'A featured business is shown as a full-width banner in the app’s marketplace.', on: false };
  if (until && new Date(until).getTime() <= now) return { tone: 'neutral', tag: 'Ended', text: `It was featured until ${day(until)}.`, on: false };
  return { tone: 'ok', tag: 'Featured', text: until ? `Shown as a banner in the app’s marketplace until ${day(until)}.` : 'Shown as a banner in the app’s marketplace, with no end date.', on: true };
}

/** The end of the chosen day in Ghana, which is on UTC all year. @param {string} date YYYY-MM-DD */
export const endOfDay = (date) => (date ? `${date}T23:59:59.000Z` : null);

/** @param {{ bizId: string, name: string, featured: boolean | null, until: string | null, suspended: boolean, rights: ReturnType<typeof import('./useRights').useRights> }} props */
export function FeaturedCard({ bizId, name, featured, until, suspended, rights }) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(/** @type {null | 'on' | 'off'} */ (null));
  const [date, setDate] = useState('');
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const save = useMutation({
    mutationFn: async (/** @type {boolean} */ on) => {
      const res = await bizApi.feature(bizId, on ? { featured: true, featuredUntil: endOfDay(date) } : { featured: false });
      if (res?.business?.isFeatured !== on) throw new Error('The server answered without confirming this. Refresh to see how it stands.');
    },
    onSuccess: (_d, on) => {
      setAsking(null);
      toast.success(on ? 'Featured in the marketplace.' : 'No longer featured.');
      qc.invalidateQueries({ queryKey: ['compliance', 'business'] });
    },
    onError: (/** @type {any} */ e) => { rights.heard('business.manage', e); setError(e.message); },
  });
  const state = featuredState(featured, until);
  const may = rights.can('business.manage');
  const ask = (/** @type {'on' | 'off'} */ what) => { setError(null); setDate(''); setAsking(what); };
  const today = new Date().toISOString().slice(0, 10);
  return (
    <section className="i-section" data-testid="featured">
      <Card><CardBody>
        <div className="i-row">
          <span className="ov-well"><Star size={16} strokeWidth={1.75} aria-hidden /></span>
          <div className="i-row__main">
            <div className="i-row__title">Featured in the marketplace</div>
            <div className="i-row__meta">{state.text}{state.on && suspended ? ' It is suspended, so nobody sees it now.' : ''}{may ? '' : ` ${rights.why('business.manage')}`}</div>
          </div>
          <div className="i-row__end">
            <Tag tone={state.tone}>{state.tag}</Tag>
            {may && featured !== null && (state.on
              ? <Button size="sm" onClick={() => ask('off')}>Stop</Button>
              : <Button size="sm" disabled={suspended} onClick={() => ask('on')}>Feature</Button>)}
          </div>
        </div>
      </CardBody></Card>
      <DecisionDialog open={asking !== null} onClose={() => setAsking(null)}
        title={asking === 'off' ? `Stop featuring ${name}?` : `Feature ${name}?`}
        body={asking === 'off' ? 'It goes back to its usual place in the marketplace. Nothing else about it changes.' : 'It is shown as a full-width banner in the app’s marketplace straight away.'}
        confirmLabel={asking === 'off' ? 'Stop featuring' : 'Feature it'} pending={save.isPending} error={error}
        onConfirm={() => save.mutateAsync(asking === 'on').catch(() => undefined)}>
        {asking === 'on' && (
          <Field label="Last day (optional)" hint="Leave it empty for no end date.">
            {({ id }) => <Input id={id} type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} />}
          </Field>
        )}
        <p className="i-small" style={{ margin: 0 }}>The audit log records who changed it.</p>
      </DecisionDialog>
    </section>
  );
}
