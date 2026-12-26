/**
 * The one small box that asks "Is it really you?" before a grave act, whichever
 * page it was pressed on (lib/adminProof). It asks only for what this account
 * has: the authenticator's code, the password, or Google and Apple.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { auth } from '@/lib/api';
import { keepProof, whenAsked } from '@/lib/adminProof';
import { askProvider, offeredProviders, prepareProviderSignIn, providerName } from '@/lib/providerSignIn';
import { Button, Field, Input } from '@/components/forge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/forge/Dialog';
import { failMessage } from './parts';

const CODE = /^\d{6}$/;

/** @param {{ ways: import('@/lib/adminProof').Way[], onDone: (yes: boolean) => void }} props */
export function ProofQuestion({ ways, onDone }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(/** @type {string|null} */ (null));
  const [error, setError] = useState('');
  const asksCode = ways.includes('code');
  const asksPassword = ways.includes('password');
  const providers = offeredProviders().filter((p) => ways.includes(/** @type {any} */ (p)));
  const anyProvider = providers.length > 0;
  useEffect(() => { if (anyProvider) prepareProviderSignIn().catch(() => {}); }, [anyProvider]);

  const send = async (/** @type {string} */ by, /** @type {() => Promise<object|null>} */ proof) => {
    setBusy(by);
    setError('');
    try {
      const body = await proof();
      if (body) {
        keepProof(await auth.prove(body));
        onDone(true);
        return;
      }
    } catch (e) {
      setText('');
      setError(failMessage(e, 'That could not be checked. Nothing was changed.'));
    }
    setBusy(null);
  };
  const typed = () => send('typed', async () => (asksCode ? { totpToken: text.replace(/\s/g, '') } : { password: text }));
  const ready = asksCode ? CODE.test(text.replace(/\s/g, '')) : text.length > 0;

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ready && !busy) typed(); }} data-testid="proof-box">
      <DialogHeader>
        <DialogTitle>Is it you?</DialogTitle>
        <DialogDescription>You will not be asked again for 15 minutes.</DialogDescription>
      </DialogHeader>
      <div className="i-stack">
        {(asksCode || asksPassword) && (
          <Field label={asksCode ? 'Code from your authenticator app' : 'Your password'} error={error}>
            {({ id, invalid }) => (
              <Input id={id} invalid={invalid} autoFocus type={asksCode ? 'text' : 'password'} value={text}
                inputMode={asksCode ? 'numeric' : undefined} maxLength={asksCode ? 7 : 200}
                autoComplete={asksCode ? 'one-time-code' : 'current-password'}
                onChange={(/** @type {any} */ e) => { setText(e.target.value); setError(''); }} />
            )}
          </Field>
        )}
        {providers.map((p) => (
          <Button key={p} type="button" block loading={busy === p} disabled={Boolean(busy)}
            onClick={() => send(p, async () => { const ssoIdToken = await askProvider(p); return ssoIdToken ? { ssoProvider: p, ssoIdToken } : null; })}>
            Continue with {providerName(p)}
          </Button>
        ))}
        {!asksCode && !asksPassword && error && <p className="i-small" role="alert">{error}</p>}
        {!asksCode && !asksPassword && !anyProvider && (
          <p className="i-small">This account has no password yet. Sign out, choose “Forgot your password?” and set one, then try again.</p>
        )}
        {!asksCode && asksPassword && (
          <p className="i-small" style={{ margin: 0 }}>
            An authenticator app is safer. <Link to="/config" className="underline" onClick={() => onDone(false)}>Turn it on in Settings</Link>
          </p>
        )}
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={() => onDone(false)}>Cancel</Button>
        {(asksCode || asksPassword) && <Button type="submit" variant="primary" loading={busy === 'typed'} disabled={!ready || Boolean(busy)}>Confirm</Button>}
      </DialogFooter>
    </form>
  );
}

export default function ProofBox() {
  const [ways, setWays] = useState(/** @type {import('@/lib/adminProof').Way[]|null} */ (null));
  const answer = useRef(/** @type {((yes: boolean) => void)|null} */ (null));
  const done = (/** @type {boolean} */ yes) => { answer.current?.(yes); answer.current = null; setWays(null); };

  useEffect(() => {
    const stop = whenAsked((next) => new Promise((resolve) => { answer.current = resolve; setWays(next); }));
    // Signed out while it was open: whoever waits hears no.
    return () => { stop(); answer.current?.(false); answer.current = null; };
  }, []);

  return (
    <Dialog open={ways !== null} onOpenChange={(/** @type {boolean} */ open) => { if (!open) done(false); }}>
      <DialogContent className="max-w-sm">{ways && <ProofQuestion ways={ways} onDone={done} />}</DialogContent>
    </Dialog>
  );
}
