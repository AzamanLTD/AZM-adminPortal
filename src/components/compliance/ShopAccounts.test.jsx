import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ShopAccounts, { AccountRow } from './ShopAccounts';

vi.mock('@/components/compliance/useRights', () => ({
  useRights: () => ({can: () => false}),
}));
vi.mock('@/components/forge', () => ({Button:'button', Card:'section', CardBody:'div'}));
vi.mock('@/lib/api', () => ({apiRequest: vi.fn()}));

describe('merchant receiving accounts', () => {
  it('does not mount a queue without approval permission', () => {
    expect(renderToStaticMarkup(<ShopAccounts />)).toBe('');
  });

  it.each(['MOMO','BANK'])('keeps %s account details out of the collapsed row', channel => {
    const account = {business:'id',businessName:'Store',bizId:'BIZ',revision:'rev',approved:false,
      method:{channel,provider:'Provider',accountName:'Private holder',accountNumber:'0241234567'}};
    const html = renderToStaticMarkup(<AccountRow account={account} canRevoke onReview={vi.fn()} />);
    expect(html).toContain('4567');
    expect(html).not.toContain('0241234567');
    expect(html).not.toContain('Private holder');
    expect(html).not.toContain('<form');
  });
});
