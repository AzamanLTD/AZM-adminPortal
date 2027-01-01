import { useContext, useState } from 'react';
import { toast } from 'sonner';
import { z } from 'zod';
import { DecisionDialog } from '@/components/compliance/DecisionDialog';
import { useRights } from '@/components/compliance/useRights';
import { Button, Field, Input, Segmented, Textarea } from '@/components/forge';
import { AuthContext } from '@/lib/AuthContext';
import { apiRequest } from '@/lib/api';

const permission = 'platform.settings';
const endpoint = '/api/admin/announcements';
const audiences = [
  { value: 'MISSING_PHONE', label: 'Phone reminder' },
  { value: 'ALL', label: 'Everyone' },
];
const count = z.number().int().nonnegative();
const receipt = z.object({
  success: z.literal(true),
  audience: z.enum(['MISSING_PHONE', 'ALL']),
  title: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1).max(500),
  count,
  campaignId: z.uuidv4(),
  alreadyPublished: z.boolean().optional(),
  originalCount: count.optional(),
});

const accounts = (n) => n === 1 ? '1 account' : n.toLocaleString() + ' accounts';

export function AnnouncementAction() {
  const user = useContext(AuthContext)?.user;
  const rights = useRights();
  if (!user?.id || !rights.can(permission)) return null;
  return <Composer key={user.id} onRefusal={(error) => rights.heard(permission, error)} />;
}

function Composer({ onRefusal }) {
  const [open, setOpen] = useState(false);
  const [audience, setAudience] = useState('MISSING_PHONE');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [review, setReview] = useState(/** @type {z.infer<typeof receipt> | null} */ (null));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const reminder = audience === 'MISSING_PHONE';
  const missing = !reminder && (!title.trim() || !body.trim());
  const edit = () => { setReview(null); setError(''); };
  const close = () => {
    setOpen(false);
    edit();
    setTitle('');
    setBody('');
    setAudience('MISSING_PHONE');
  };

  async function submit() {
    if (pending || missing || review?.count === 0) return;
    const text = reminder ? {} : { title: title.trim(), body: body.trim() };
    setPending(true);
    setError('');
    try {
      const response = await apiRequest(review ? endpoint : endpoint + '/preview', {
        method: 'POST',
        body: JSON.stringify({ audience, ...text, ...(review && { campaignId: review.campaignId }) }),
      });
      const result = receipt.parse(response);
      if (result.audience !== audience || (!reminder && (result.title !== text.title || result.body !== text.body))) {
        throw new Error('Unexpected announcement');
      }
      if (!review) {
        setReview(result);
        return;
      }
      const total = result.alreadyPublished ? result.originalCount : result.count;
      if (result.campaignId !== review.campaignId || result.title !== review.title || result.body !== review.body
        || total !== review.count || (result.alreadyPublished && result.count !== 0)) {
        throw new Error('Unexpected publication receipt');
      }
      close();
      toast.success((result.alreadyPublished ? 'Already published to ' : 'Published to ') + accounts(total) + '.');
    } catch (e) {
      if (e.code === 'REVIEW_REQUIRED') {
        setReview(null);
        setError('The audience changed or the review expired. Preview this notice again.');
      } else if (e.code === 'ADMIN_PROOF_REQUIRED') {
        setError('Confirm your identity to publish this notice.');
      } else if (onRefusal(e)) {
        toast.error('You no longer have permission to publish notices.');
      } else {
        setError(review
          ? 'Publication could not be confirmed. Retry here to check the same notice without sending it twice.'
          : 'The audience could not be checked. Please try again.');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>New announcement</Button>
      <DecisionDialog key={review?.campaignId || 'draft'} open={open} onClose={close}
        title={review ? 'Review announcement' : 'New announcement'}
        body="Appears in the Azaman notification center. No SMS or email will be sent."
        pending={pending} disabled={missing || review?.count === 0} error={error}
        confirmLabel={review ? 'Publish notice' : 'Preview audience'} onConfirm={submit}>
        {!review && (
          <fieldset disabled={pending} className="grid gap-4 min-w-0">
            <Segmented ariaLabel="Audience" options={audiences} value={audience}
              onChange={(value) => { if (!pending) { setAudience(value); setError(''); } }} />
            {!reminder && (
              <>
                <Field label="Title" hint={title.length + '/100'}>
                  {({ id }) => <Input id={id} maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />}
                </Field>
                <Field label="Message" hint={body.length + '/500'}>
                  {({ id }) => <Textarea id={id} maxLength={500} value={body} onChange={(e) => setBody(e.target.value)} />}
                </Field>
              </>
            )}
          </fieldset>
        )}
        <div className="grid gap-2">
          <strong>{reminder ? 'Only accounts without a verified phone number' : 'Everyone on Azaman'}</strong>
          {reminder && <p>The reminder opens phone verification in Settings so contacts can find them.</p>}
          {review && (
            <>
              <p role="status">{review.count ? accounts(review.count) + ' currently eligible' : 'No eligible accounts.'}</p>
              <div className="i-banner" style={{ display: 'block', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
                <strong>{review.title}</strong>
                <p>{review.body}</p>
              </div>
              <Button variant="ghost" onClick={edit} disabled={pending}>Edit audience or message</Button>
            </>
          )}
        </div>
      </DecisionDialog>
    </>
  );
}
