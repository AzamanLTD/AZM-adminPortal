// A new password for an admin who forgot theirs: ask for a link or a code, then
// give it back with the new password. Open to everyone, signed in or not; it
// signs nobody in. The server never resets an admin by a text alone: it also
// asks for the authenticator (services/signIn/passwordReset.js).
//
// The link's secret is after the # of the address, where no server sees it, and
// is taken out of the address as soon as the page has read it.
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import api from '@/lib/api';
import { AlertCircle } from '@/components/icons';
import { Button, Card, CardBody, Field, Input, Skel } from '@/components/forge';
import { Failed } from '@/components/kit';
import { afterRefusal, formProblem, MIN_PASSWORD, SUPPORT, tokenIn } from '@/lib/passwordReset';

const Support = () => <a href={`mailto:${SUPPORT}`}>{SUPPORT}</a>;

function Problem({ children }) {
  if (!children) return null;
  return (
    <div className="i-banner i-banner--stop" role="alert">
      <AlertCircle size={16} strokeWidth={1.75} />
      <div className="i-banner__body">{children}</div>
    </div>
  );
}

/** @param {{ options: { email: boolean, text: boolean }, onSent: (sent: { channel: string, message: string, requestId?: string }) => void }} props */
function Ask({ options, onSent }) {
  const [channel, setChannel] = useState(options.email ? 'email' : 'text');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const byEmail = channel === 'email';

  const send = async (e) => {
    e.preventDefault();
    setError('');
    if (!to.trim()) { setError(byEmail ? 'Enter your email address.' : 'Enter your phone number.'); return; }
    setBusy(true);
    try {
      const answer = await api.passwordReset.ask(byEmail ? { channel, email: to.trim() } : { channel, phoneNumber: to.trim() });
      onSent({ channel, message: answer.message, requestId: answer.requestId });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={send} style={{ display: 'grid', gap: 16 }}>
      <Field label={byEmail ? 'Email' : 'Phone number'} hint={byEmail ? undefined : 'The number you confirmed in the Azaman app'}>
        {({ id }) => <Input key={channel} id={id} type={byEmail ? 'email' : 'tel'} autoComplete={byEmail ? 'email' : 'tel'} value={to} onChange={(e) => setTo(e.target.value)} />}
      </Field>
      <Problem>{error}</Problem>
      <Button type="submit" variant="primary" block loading={busy}>{byEmail ? 'Email me a link' : 'Text me a code'}</Button>
      {options.email && options.text && (
        <Button type="button" variant="ghost" block disabled={busy} onClick={() => { setChannel(byEmail ? 'text' : 'email'); setTo(''); setError(''); }}>
          {byEmail ? 'Use my phone number instead' : 'Use my email instead'}
        </Button>
      )}
    </form>
  );
}

/**
 * `proof` is { token } from a link or { requestId } of a texted code.
 * @param {{ proof: { token?: string, requestId?: string }, onDone: () => void, onAgain: () => void }} props
 */
function Choose({ proof, onDone, onAgain }) {
  const texted = !proof.token;
  const [form, setForm] = useState({ code: '', password: '', again: '', totp: '' });
  const [step, setStep] = useState({ asksCode: false, ended: false, error: '' });
  const [busy, setBusy] = useState(false);
  const { asksCode, ended, error } = step;
  const field = (/** @type {'code'|'password'|'again'|'totp'} */ name) => ({ value: form[name], onChange: (e) => setForm({ ...form, [name]: e.target.value }) });

  const save = async (e) => {
    e.preventDefault();
    const problem = formProblem(form, { texted, asksCode });
    setStep({ ...step, error: problem || '' });
    if (problem) return;
    setBusy(true);
    try {
      await api.passwordReset.confirm({
        ...proof,
        ...(texted && { code: form.code.trim() }),
        newPassword: form.password,
        ...(asksCode && { totpToken: form.totp.trim() }),
      });
      onDone();
    } catch (err) {
      setBusy(false);
      setForm((now) => ({ ...now, totp: '' }));
      setStep(afterRefusal(err, { texted, asksCode }));
    }
  };

  return (
    <form onSubmit={save} style={{ display: 'grid', gap: 16 }}>
      {!ended && (<>
        {texted && (
          <Field label="Code from the text">
            {({ id }) => <Input id={id} inputMode="numeric" autoComplete="one-time-code" {...field('code')} />}
          </Field>
        )}
        <Field label="New password" hint={`At least ${MIN_PASSWORD} characters`}>
          {({ id }) => <Input id={id} type="password" autoComplete="new-password" {...field('password')} />}
        </Field>
        <Field label="New password again">
          {({ id }) => <Input id={id} type="password" autoComplete="new-password" {...field('again')} />}
        </Field>
        {asksCode && (
          <Field label="Authenticator code" hint="From your authenticator app, or one of your backup codes">
            {({ id }) => <Input id={id} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} {...field('totp')} />}
          </Field>
        )}
      </>)}
      <Problem>{error}</Problem>
      {!ended && <Button type="submit" variant="primary" block loading={busy}>{busy ? 'Saving' : 'Save new password'}</Button>}
      <Button type="button" variant="ghost" block disabled={busy} onClick={onAgain}>{texted ? 'Ask for a new code' : 'Ask for a new link'}</Button>
    </form>
  );
}

export default function ResetPassword() {
  const [token, setToken] = useState(() => tokenIn(globalThis.location?.hash ?? ''));
  const [sent, setSent] = useState(/** @type {{ channel: string, message: string, requestId?: string } | null} */ (null));
  const [done, setDone] = useState(false);
  const choosing = Boolean(token) || sent?.channel === 'text';
  const options = useQuery({ queryKey: ['password-reset-options'], queryFn: api.passwordReset.options, enabled: !choosing && !sent, retry: false });

  useEffect(() => {
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  const again = () => { setToken(null); setSent(null); };

  let words = 'We send you a link or a code, and you choose a new password.';
  let body;
  if (done) {
    words = 'Your password is changed and every device is signed out. Sign in with the new one.';
    body = null;
  } else if (choosing) {
    words = sent?.message || 'Choose a new password for your Azaman account. Every device will be signed out.';
    body = <Choose key={token || sent?.requestId} proof={token ? { token } : { requestId: sent?.requestId }} onDone={() => setDone(true)} onAgain={again} />;
  } else if (sent) {
    words = sent.message;
    body = <Button type="button" variant="ghost" block onClick={again}>Nothing came? Ask again</Button>;
  } else if (options.isError) {
    body = <Failed inline testId="reset-failed" title="This page could not be loaded just now." onRetry={() => options.refetch()} />;
  } else if (!options.data) {
    body = <Skel h={120} />;
  } else if (!options.data.email && !options.data.text) {
    words = 'We cannot send a reset link or a code yet.';
    body = <p className="i-text" style={{ margin: 0 }}>Write to <Support /> from the email of your account and we will help you.</p>;
  } else {
    body = <Ask options={options.data} onSent={setSent} />;
  }

  return (
    <main className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg)', padding: 24 }}>
      <div className="w-full" style={{ maxWidth: 400 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
          <img src="/azaman-logo.png" alt="Azaman" style={{ width: 36, height: 36, borderRadius: 'var(--r2)', objectFit: 'contain' }} />
          <p style={{ margin: 0, font: '600 15px/1.3 var(--font)', color: 'var(--text)' }}>Azaman <span className="i-small">Admin portal</span></p>
        </div>
        <Card>
          <CardBody>
            <h1 style={{ margin: '0 0 6px', font: '600 22px/1.25 var(--font)', letterSpacing: '-0.015em', color: 'var(--text)' }}>{done ? 'Password changed' : 'Reset your password'}</h1>
            <p className="i-muted" role="status" style={{ margin: '0 0 24px' }}>{words}</p>
            {body}
            {/* A full load: whatever this browser held of the old session is gone. */}
            <a href="/login" className={done ? 'f-btn f-btn--primary' : 'i-small'} style={{ display: 'grid', placeItems: 'center', minHeight: 44, marginTop: 12 }}>{done ? 'Sign in' : 'Back to sign in'}</a>
          </CardBody>
        </Card>
      </div>
    </main>
  );
}
