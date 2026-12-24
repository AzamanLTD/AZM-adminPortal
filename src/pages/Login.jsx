import { useId, useState } from 'react';
import { useAuth } from '@/lib/AuthContext';
import { nextSignInStep } from '@/lib/signInStep';
import { Eye, EyeOff, AlertCircle, Check } from '@/components/icons';
import { Button, Card, CardBody, Field, Input } from '@/components/forge';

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
  const { login } = useAuth();
  const passwordId = useId();
  const [email,    setEmail]    = useState('');
  const [password, setPassword] = useState('');
  const [showPw,   setShowPw]   = useState(false);
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState('');
  // The password was right and the server wants the authenticator code too.
  const [asksCode, setAsksCode] = useState(false);
  const [code,     setCode]     = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const result = await login(email, password, asksCode ? code.trim() : undefined);
    const next = nextSignInStep(result);
    setAsksCode(next.asksCode);
    setError(next.error);
    setCode('');
    setLoading(false);
  };

  const back = () => { setAsksCode(false); setCode(''); setError(''); };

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
              <p className="i-muted" style={{ margin: '0 0 24px' }}>{asksCode ? 'Enter the code from your authenticator app.' : 'Admin access only'}</p>

              <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 16 }}>
                {asksCode ? (
                  <Field label="Authenticator code">
                    {({ id }) => (
                      <Input
                        id={id}
                        required
                        autoFocus
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                      />
                    )}
                  </Field>
                ) : (<>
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

                <Button type="submit" variant="primary" block loading={loading} style={{ marginTop: 4 }}>
                  {loading ? 'Signing in' : asksCode ? 'Continue' : 'Sign in'}
                </Button>
                {asksCode && <Button type="button" variant="ghost" block disabled={loading} onClick={back}>Back</Button>}
              </form>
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
