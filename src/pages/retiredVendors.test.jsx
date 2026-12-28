import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import api, { opsReads } from '@/lib/api';
import Users from './Users';

it('opens people for an old vendor link without starting a vendor review query', () => {
  const client = new QueryClient();
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/users?tab=vendors']}><Users /></MemoryRouter>
    </QueryClientProvider>,
  );
  expect(html).toContain('Users and KYC');
  expect(html).toContain('People');
  expect(html).not.toContain('Vendors to be');
  expect(client.getQueryCache().findAll().map((q) => q.queryKey[1])).not.toContain('vendor-apps');
  expect(api).not.toHaveProperty('vendors');
  expect(opsReads).not.toHaveProperty('vendorApplications');
});
