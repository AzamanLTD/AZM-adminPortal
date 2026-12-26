/**
 * The second step the server asks for before an act that matters: the code from
 * an authenticator app, or the password of an account without one
 * (middleware/require2FA). Which one the account uses is the person's to say.
 */
import { Button, Field, Input } from '@/components/forge';

/** @typedef {{ mode: 'totp'|'password', text: string }} Step */
/** @type {Step} */
export const EMPTY_STEP = { mode: 'totp', text: '' };

/** What goes with the request, or null while it is not filled in. @param {Step} step @returns {import('@/lib/azamanJobs').Factor|null} */
export function factorOf({ mode, text }) {
  if (mode === 'password') return text ? { password: text } : null;
  const code = text.replace(/\s/g, '');
  return /^\d{6}$/.test(code) ? { totpToken: code } : null;
}

/**
 * What to ask for after the server said no: the other kind when it names it.
 * What was typed is used up either way.
 * @param {Step} step @param {unknown} error @returns {Step}
 */
export function stepAfter(step, error) {
  const code = /** @type {any} */ (error)?.code;
  return { mode: code === 'PASSWORD_REQUIRED' ? 'password' : code === '2FA_REQUIRED' ? 'totp' : step.mode, text: '' };
}

/** @param {{ step: Step, onChange: (step: Step) => void }} props */
export default function SecondStep({ step, onChange }) {
  const totp = step.mode === 'totp';
  return (
    <div className="i-stack" style={{ gap: 'var(--s-2)', justifyItems: 'start' }}>
      <Field label={totp ? 'Code from your authenticator app' : 'Your password'} hint="To be sure it is you" required>
        {({ id }) => (
          <Input id={id} type={totp ? 'text' : 'password'} inputMode={totp ? 'numeric' : undefined} maxLength={totp ? 7 : 200}
            autoComplete={totp ? 'one-time-code' : 'current-password'} value={step.text}
            onChange={(/** @type {any} */ e) => onChange({ ...step, text: e.target.value })} />
        )}
      </Field>
      <Button size="sm" variant="ghost" onClick={() => onChange({ mode: totp ? 'password' : 'totp', text: '' })}>
        {totp ? 'Use my password instead' : 'Use an authenticator code'}
      </Button>
    </div>
  );
}
