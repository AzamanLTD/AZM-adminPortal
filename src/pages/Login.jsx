import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { askedWords, nextSignInStep } from '@/lib/signInStep';
import { askProvider, providerName } from '@/lib/providerSignIn';
import { Eye, EyeOff, AlertCircle, Check } from '@/components/icons';
import { Button, Card, CardBody, Field, Input } from '@/components/forge';
import ProviderButtons from '@/components/ProviderButtons';

// What the portal is for, said on the brand panel.
const POINTS = [
  'Real-time platform stats',
  'KYC and KYB compliance queue',
  'Fee engine and revenue reporting',
  'Susu group monitoring',
  'Withdrawal and dispute management',
];

/** @param {{ small?: boolean }} props */
function Brand({ small = false }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <img src="/azaman-logo.png" alt="Azaman" style={{ width: small ? 36 : 40, height: small ? 36 : 40, borderRadius: 'var(--r2)', objectFit: 'contain' }} />
      <div>
        <p style={{ margin: 0, font: '600 15px/1.3 var(--font)', color: 'var(--text)' }}>Azaman</p>
        <p className="i-small" style={{ margin: 0 }}>Admin portal</p>
      </div>
    </div>
  );
}

export default function Login() {
  const { login, loginWithProvider } = useAuth();
  const passwordId = useId();
  const [email,    setEmail]    = useState('');
  const [password, setPassword] = useState('');
  const [showPw,   setShowPw]   = useState(false);
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState('');
  // What the server wants on top of the sign-in it was given: the
  // authenticator code, the account's password (Google and Apple), or both.
  const [asked,    setAsked]    = useState(/** @type {{ asksCode?: boolean, asksPassword?: boolean }} */ ({}));
  const [proof,    setProof]    = useState({ code: '', password: '' });
  // Google's or Apple's proof, sent again with what is asked; null for email.
  const [attempt,  setAttempt]  = useState(/** @type {{ provider: string, idToken: string } | null} */ (null));
  const [picking,  setPicking]  = useState(/** @type {string | null} */ (null));
  const { asksCode, asksPassword } = asked;
  const asking = Boolean(asksCode || asksPassword);

  const enter = async (/** @type {{ provider: string, idToken: string } | null} */ by) => {
    const totpToken = asksCode ? proof.code.trim() : undefined;
    const result = by
      ? await loginWithProvider({ ...by, ...(asksPassword && { password: proof.password }), ...(totpToken && { totpToken }) })
      : await login(email, password, totpToken);
    const { error: problem, ...next } = nextSignInStep(result, asked, by ? providerName(by.provider) : undefined);
    setAsked(next);
    setAttempt(next.asksCode || next.asksPassword ? by : null);
    setError(problem);
    setProof({ code: '', password: '' });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    await enter(attempt);
    setLoading(false);
  };

  const pick = async (/** @type {string} */ provider) => {
    setError('');
    setPicking(provider);
    try {
      const idToken = await askProvider(provider);
      if (idToken) await enter({ provider, idToken });
    } catch (err) {
      setError(err.message);
    }
    setPicking(null);
  };

  const back = () => { setAsked({}); setAttempt(null); setProof({ code: '', password: '' }); setError(''); };

  return (
    <div className="min-h-screen flex" style={{ background: 'var(--bg)' }}>

      {/* Left panel: the brand */}
      <div
        className="hidden lg:flex flex-col justify-between w-[420px] shrink-0"
        style={{ padding: 40, borderRight: '1px solid var(--line)', background: 'var(--surface-sunk)' }}
      >
        <div>
          <div style={{ marginBottom: 48 }}><Brand /></div>
          <h1 style={{ margin: '0 0 12px', font: '600 30px/1.2 var(--font)', letterSpacing: '-0.022em', color: 'var(--text)' }}>
            Platform control center
          </h1>
          <p className="i-muted" style={{ margin: 0 }}>
            Manage users, compliance, finance, Susu groups, and merchants across the Azaman platform.
          </p>
        </div>

        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 14 }}>
          {POINTS.map((point) => (
            <li key={point} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ width: 28, height: 28, flex: 'none', display: 'grid', placeItems: 'center', borderRadius: 'var(--r2)', background: 'var(--surface)', border: '1px solid var(--line)', color: 'var(--text-2)' }}>
                <Check size={16} strokeWidth={1.75} />
              </span>
              <span className="i-text" style={{ color: 'var(--text)' }}>{point}</span>
            </li>
          ))}
        </ul>

        <p className="i-small" style={{ margin: 0 }}>© 2026 Azaman. All rights reserved.</p>
      </div>

      {/* Right panel: the form, on a card */}
      <div className="flex-1 flex items-center justify-center" style={{ padding: 24 }}>
        <div className="w-full" style={{ maxWidth: 400 }}>
          {/* The brand, on a screen too narrow for its panel */}
          <div className="lg:hidden" style={{ marginBottom: 24 }}><Brand small /></div>

          <Card>
            <CardBody>
              <h2 style={{ margin: '0 0 6px', font: '600 22px/1.25 var(--font)', letterSpacing: '-0.015em', color: 'var(--text)' }}>Sign in</h2>
              <p className="i-muted" style={{ margin: '0 0 24px' }}>{askedWords(asked)}</p>

              {!asking && <ProviderButtons busy={picking ?? (loading ? 'email' : null)} onPick={pick} />}

              <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 16 }}>
                {asking ? (<>
                  {asksPassword && (
                    <Field label="Azaman password">
                      {({ id }) => (
                        <Input
                          id={id}
                          type="password"
                          required
                          autoFocus
                          autoComplete="current-password"
                          value={proof.password}
                          onChange={(e) => setProof({ ...proof, password: e.target.value })}
                        />
                      )}
                    </Field>
                  )}
                  {asksCode && (
                    <Field label="Authenticator code" hint="No phone with you? Use one of your backup codes.">
                      {({ id }) => (
                        <Input
                          id={id}
                          required
                          autoFocus={!asksPassword}
                          autoComplete="one-time-code"
                          autoCapitalize="characters"
                          spellCheck={false}
                          value={proof.code}
                          onChange={(e) => setProof({ ...proof, code: e.target.value })}
                        />
                      )}
                    </Field>
                  )}
                </>) : (<>
                  <Field label="Email">
                    {({ id }) => (
                      <Input
                        id={id}
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="admin@azaman.me"
                        autoComplete="email"
                      />
                    )}
                  </Field>

                  <div className="f-field">
                    <label htmlFor={passwordId}>Password</label>
                    <div style={{ position: 'relative' }}>
                      <Input
                        id={passwordId}
                        type={showPw ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        autoComplete="current-password"
                        style={{ paddingRight: 44 }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        icon={showPw ? EyeOff : Eye}
                        aria-label={showPw ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPw((s) => !s)}
                        style={{ position: 'absolute', right: 4, top: '50%', translate: '0 -50%' }}
                      />
                    </div>
                  </div>
                </>)}

                {error && (
                  <div className="i-banner i-banner--stop" role="alert">
                    <AlertCircle size={16} strokeWidth={1.75} />
                    <div className="i-banner__body">{error}</div>
                  </div>
                )}

                <Button type="submit" variant="primary" block loading={loading} disabled={Boolean(picking)} style={{ marginTop: 4 }}>
                  {loading ? 'Signing in' : asking ? 'Continue' : 'Sign in'}
                </Button>
                {asking && <Button type="button" variant="ghost" block disabled={loading} onClick={back}>Back</Button>}
              </form>
              {!asking && (
                <Link to="/reset-password" className="i-small" style={{ display: 'grid', placeItems: 'center', minHeight: 44, marginTop: 8 }}>
                  Forgot your password?
                </Link>
              )}
            </CardBody>
          </Card>

          <p className="i-small" style={{ margin: '20px 0 0', textAlign: 'center' }}>
            Only admin accounts can access this portal.
          </p>
        </div>
      </div>
    </div>
  );
}
