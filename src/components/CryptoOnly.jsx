/**
 * A page that is only about USDC. While USDC is out of the portal
 * (lib/cryptoScope) it is on no menu; an old link or bookmark to it says so
 * plainly and points to where the work is done now, instead of a blank page.
 */
import { Link } from 'react-router-dom';
import { Card } from '@/components/forge';
import { Empty, PageHead } from '@/components/kit';
import { Percent } from '@/components/icons';
import { usdcOn } from '@/lib/cryptoScope';

/** @param {{ title: string, children: import('react').ReactNode }} props */
export function CryptoOnly({ title, children }) {
  if (usdcOn()) return <>{children}</>;
  return (
    <div data-testid="not-at-launch">
      <PageHead title={title} lede="This page is not in use while Azaman works in cedis only." />
      <Card>
        <Empty icon={Percent} title="Nothing to set here now" body="Its settings are kept as they are. The fees in use are set in the Fee lab." />
        <p style={{ margin: 0, padding: '0 20px 24px', textAlign: 'center' }}><Link to="/fee-lab" className="i-link">Open the Fee lab</Link></p>
      </Card>
    </div>
  );
}
