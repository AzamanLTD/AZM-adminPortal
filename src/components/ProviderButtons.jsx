import { useEffect } from 'react';

import { Button } from '@/components/forge';
import { Apple, Google } from '@/components/icons';
import { offeredProviders, prepareProviderSignIn, providerName } from '@/lib/providerSignIn';

const ICONS = { google: Google, apple: Apple };

/**
 * "Continue with Google" and Apple, for the ones this build offers.
 * @param {{ busy: string | null, onPick: (provider: string) => void }} props
 */
export default function ProviderButtons({ busy, onPick }) {
  const providers = offeredProviders();
  const any = providers.length > 0;
  useEffect(() => { if (any) prepareProviderSignIn().catch(() => {}); }, [any]);
  if (!any) return null;
  return (
    <div style={{ display: 'grid', gap: 10, marginBottom: 20 }}>
      {providers.map((p) => (
        <Button key={p} type="button" block icon={ICONS[p]} loading={busy === p} disabled={Boolean(busy)} onClick={() => onPick(p)} style={{ minHeight: 44 }}>
          Continue with {providerName(p)}
        </Button>
      ))}
      <p className="i-small" style={{ margin: '6px 0 0', textAlign: 'center' }}>or with your email</p>
    </div>
  );
}
