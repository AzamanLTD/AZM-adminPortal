// Owners' contacts and the lists behind users.view. The server lists
// businesses to every admin role but leaves out the owner's account without
// users.view (contactsHidden); vendor applications stay behind users.view.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ownerContacts, readBusinessesPage } from '@/lib/readers/compliance';
import Businesses, { OwnerCell } from './Businesses';
import BusinessDetail from './BusinessDetail';
import { ListFailed } from './Users';

const ROW = { id: 'bp-1', bizId: 'BIZ-100000001', businessName: 'Ama Owusu Fabrics', kybStatus: 'VERIFIED', isSuspended: false, totalEscrows: 4, completedEscrows: 3, totalVolume: 320.75 };
const hiddenList = { success: true, contactsHidden: true, businesses: [{ ...ROW, owner: null }], total: 1, page: 1, pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } };

describe('an owner\'s contacts left out by the server', () => {
  it('the list and its rows say so', () => {
    expect(readBusinessesPage(hiddenList)?.rows[0].contactsHidden).toBe(true);
    expect(readBusinessesPage({ ...hiddenList, contactsHidden: undefined, businesses: [{ ...ROW, contactsHidden: true }] })?.rows[0].contactsHidden).toBe(true);
    expect(readBusinessesPage({ ...hiddenList, contactsHidden: undefined, businesses: [{ ...ROW, owner: { id: 7, username: 'ama' } }] })?.rows[0].contactsHidden).toBe(false);
  });

  it('are hidden, not "none", even when the flag is missing but the admin lacks users.view', () => {
    expect(ownerContacts({ contactsHidden: true, owner: { username: 'ama', email: 'a@x.test' } }, true)).toEqual({ hidden: true, username: null, email: null });
    expect(ownerContacts({ contactsHidden: false, owner: null }, false)).toEqual({ hidden: true, username: null, email: null });
    expect(ownerContacts({ contactsHidden: false, owner: { username: 'ama', email: null } }, false)).toEqual({ hidden: false, username: 'ama', email: null });
  });

  it('the owner column says who is shown them', () => {
    const html = renderToStaticMarkup(<OwnerCell row={{ contactsHidden: true, owner: null }} mayViewUsers />);
    expect(html).toContain('Shown to admins with users.view');
    expect(html).not.toMatch(/—|none/i);
    expect(renderToStaticMarkup(<OwnerCell row={{ contactsHidden: false, owner: null }} mayViewUsers />)).toContain('Owner not sent');
  });

  it('the Businesses page shows the list with the contacts marked', () => {
    const qc = new QueryClient();
    qc.setQueryData(['compliance', 'businesses', 1, { limit: '20' }], hiddenList);
    const html = renderToStaticMarkup(<QueryClientProvider client={qc}><MemoryRouter><Businesses /></MemoryRouter></QueryClientProvider>);
    expect(html).toContain('Ama Owusu Fabrics');
    expect(html).toContain('Shown to admins with users.view');
  });

  it('the business page shows who is shown the owner, never "none"', () => {
    const qc = new QueryClient();
    qc.setQueryData(['compliance', 'business', 'row', 'BIZ-100000001'], hiddenList);
    qc.setQueryData(['compliance', 'business', 'profile', 'bp-1'], { success: true, business: { ...ROW, user: null, locations: [], products: [], _count: {} } });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/businesses/BIZ-100000001']}>
          <Routes><Route path="/businesses/:bizId" element={<BusinessDetail />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(html).toContain('owner: shown to admins with users.view');
    expect(html.match(/Shown to admins with users\.view/g)?.length).toBe(2);
    expect(html).not.toContain('owned by');
  });
});

describe('vendor applications behind users.view', () => {
  it('a refusal names the right, even when the server\'s words do not', () => {
    const error = Object.assign(new Error('Forbidden'), { statusCode: 403 });
    const html = renderToStaticMarkup(<ListFailed query={{ error, refetch: () => {} }} what="vendor applications" right="users.view" />);
    expect(html).toContain('You cannot see vendor applications. Refused: needs users.view.');
    expect(html).not.toContain('Try again');
  });
});
