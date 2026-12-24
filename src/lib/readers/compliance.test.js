import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  countLabel, failureText, findBusinessRow, ghs, isPdf, kybReady, mayAct, readBusinessCount,
  readBusinessProfile, readBusinessesPage, readKybQueue, readKycPending, readOpsList, readResidencyQueue,
  readStorefrontHistory, readStorefrontMedia, readStorefrontsPage, readTradeAccounts, readUserDetail,
  readUsersPage, readVendorApplications, refusalOf, usdc,
} from './compliance';

// The switch for USDC (lib/cryptoScope) is off unless a test turns it on.
afterEach(() => vi.unstubAllEnvs());

const kybBody = {
  success: true,
  hasMore: true,
  nextCursor: 'bp-2',
  businesses: [
    {
      id: 'bp-1', bizId: 'BIZ-100000001', businessName: 'Ama Owusu Fabrics', kybStatus: 'PENDING', category: 'RETAIL',
      totalVolume: 1250.5, user: { id: 7, username: 'amaowusu', email: 'ama@example.com' },
      verificationDocuments: [
        { id: 'd-1', documentType: 'BUSINESS_REGISTRATION_CERT', documentUrl: 'https://x/cert.pdf', status: 'APPROVED', reviewNotes: null },
        { id: 'd-2', documentType: 'DIRECTOR_ID_FRONT', documentUrl: 'https://x/id.jpg', status: 'PENDING', reviewNotes: null },
      ],
    },
    { id: 'bp-2', bizId: 'BIZ-100000002', businessName: 'Kofi Chop Bar', kybStatus: 'PENDING', verificationDocuments: [] },
  ],
};

describe('money and counts', () => {
  it('writes USDC as dollars and cedis as GH₵, and nothing for no figure', () => {
    vi.stubEnv('VITE_ADMIN_USDC', 'on');
    expect(usdc(12.5)).toBe('$12.50');
    expect(usdc(-3)).toBe('-$3.00');
    expect(usdc('1250.5')).toBe('$1,250.50');
    expect(ghs(1250)).toBe('GH₵ 1,250.00');
    expect(usdc(undefined)).toBeNull();
    expect(usdc('abc')).toBeNull();
    expect(ghs(null)).toBeNull();
  });
  it('marks a first page as more', () => {
    expect(countLabel(50, true)).toBe('50+');
    expect(countLabel(3)).toBe('3');
    expect(countLabel(null)).toBeNull();
  });
});

describe('refusals and rights', () => {
  it('reads a permission refusal and its permissions', () => {
    const e = Object.assign(new Error('Admin permission required: users.kyc_approve'), { statusCode: 403, requiredPermissions: ['users.kyc_approve'] });
    expect(refusalOf(e)).toEqual({ message: 'Admin permission required: users.kyc_approve', required: ['users.kyc_approve'] });
  });
  it('reads the permission from the message when the body names none (banUser)', () => {
    const e = Object.assign(new Error('Admin permission required: users.unban'), { statusCode: 403 });
    expect(refusalOf(e)?.required).toEqual(['users.unban']);
  });
  it('is not a refusal unless 403', () => {
    expect(refusalOf(Object.assign(new Error('x'), { statusCode: 500 }))).toBeNull();
    expect(refusalOf(null)).toBeNull();
  });
  it('lets the server decide when the session carries no permissions, and remembers a refusal', () => {
    expect(mayAct({ role: 'ADMIN' }, 'business.manage')).toBe(true);
    expect(mayAct({ role: 'ADMIN', permissions: [] }, 'business.manage')).toBe(true);
    // A decision that cannot be undone is not offered until the rights are known.
    expect(mayAct({ role: 'ADMIN' }, 'users.kyc_approve')).toBe(false);
    expect(mayAct({ role: 'ADMIN', rights: 'unknown' }, 'fees.manage')).toBe(false);
    expect(mayAct({ permissions: ['users.view'] }, 'users.kyc_approve')).toBe(false);
    expect(mayAct({ permissions: ['*'] }, 'users.kyc_approve')).toBe(true);
    expect(mayAct({ role: 'ADMIN' }, 'users.kyc_approve', { 'users.kyc_approve': 'no' })).toBe(false);
  });
  it('says a missing route plainly and keeps the server message', () => {
    expect(failureText({ statusCode: 404, message: 'Not found' })).toBe('This is not available yet.');
    expect(failureText({ statusCode: 500, message: 'Internal error' })).toBe('Internal error');
    expect(failureText({ statusCode: 500, message: 'Request failed' }, 'Fallback')).toBe('Fallback');
  });
});

describe('Business KYB queue', () => {
  it('reads businesses, owners and documents', () => {
    const q = readKybQueue(kybBody);
    expect(q?.hasMore).toBe(true);
    expect(q?.nextCursor).toBe('bp-2');
    expect(q?.rows).toHaveLength(2);
    expect(q?.rows[0].owner).toEqual({ id: 7, username: 'amaowusu', email: 'ama@example.com' });
    expect(q?.rows[0].documents[0].label).toBe('Business registration certificate');
  });
  it('fails to read a wrong envelope or an unknown status', () => {
    expect(readKybQueue({ success: true, data: { businesses: [] } })).toBeNull();
    expect(readKybQueue({ businesses: [{ id: 'x', bizId: 'B', kybStatus: 'APPROVED' }] })).toBeNull();
    expect(readKybQueue({ businesses: [{ ...kybBody.businesses[0], verificationDocuments: [{ id: 'd', documentType: 'OTHER', status: 'VERIFIED' }] }] })).toBeNull();
    expect(readKybQueue(null)).toBeNull();
  });
  it('an empty queue is an empty list, not a failure', () => {
    expect(readKybQueue({ success: true, businesses: [], hasMore: false, nextCursor: null })).toEqual({ rows: [], hasMore: false, nextCursor: null });
  });
  it('verifies only when every document is approved and there is one', () => {
    expect(kybReady([])).toBe(false);
    expect(kybReady([{ status: 'APPROVED' }, { status: 'PENDING' }])).toBe(false);
    expect(kybReady([{ status: 'APPROVED' }])).toBe(true);
  });
});

describe('Users & KYC', () => {
  const usersBody = {
    success: true,
    data: {
      users: [{ id: 4, username: 'kofi', email: 'kofi@example.com', role: 'USER', kycStatus: 'PENDING', banStatus: 'ACTIVE', availableBalance: 12.5, completionRate: 98.2 }],
      pagination: { page: 1, limit: 20, totalCount: 41, totalPages: 3, hasNext: true, hasPrev: false },
    },
  };
  it('reads the page under data, with the real total', () => {
    const p = readUsersPage(usersBody);
    expect(p?.total).toBe(41);
    expect(p?.totalPages).toBe(3);
    expect(p?.hasNext).toBe(true);
    expect(p?.users[0].availableBalance).toBe(12.5);
  });
  it('does not read the old guess (users at the top, no pagination)', () => {
    expect(readUsersPage({ users: [], total: 0 })).toBeNull();
    expect(readUsersPage({ data: { users: [], pagination: {} } })).toBeNull();
  });
  it('reads pending KYC with its documents and total', () => {
    const k = readKycPending({ success: true, applications: [{ id: 9, username: 'efua', legalName: 'Efua Mensah', idType: 'GHANA_CARD', idNumber: 'GHA-1', idImageFront: 'https://x/f.jpg', createdAt: '2026-11-01T10:00:00.000Z' }], pagination: { hasMore: false, total: 1 } });
    expect(k?.rows[0].legalName).toBe('Efua Mensah');
    expect(k?.total).toBe(1);
    expect(readKycPending({ success: true, data: [] })).toBeNull();
  });
  it('reads vendor applications and trade accounts', () => {
    const v = readVendorApplications({ applications: [{ id: 'va-1', status: 'PENDING', legalName: 'Yaw Darko', user: { id: 3, username: 'yaw' } }], pagination: { total: 1 } });
    expect(v?.rows[0].user?.username).toBe('yaw');
    expect(readVendorApplications({ data: [] })).toBeNull();
    const t = readTradeAccounts({ accounts: [{ id: 'ta-1', methodType: 'MTN_MOMO', accountDetails: { number: '024' }, user: { id: 2, username: 'abena' } }] });
    expect(t?.[0].methodType).toBe('MTN_MOMO');
    expect(readTradeAccounts({ data: { accounts: [] } })).toBeNull();
  });
  it('reads the user detail under data and leaves unsent lists as null', () => {
    const d = readUserDetail({ success: true, data: { user: { id: 4, username: 'kofi', withdrawalRiskTier: 'HIGH_RISK', availableBalance: 3 }, recentTransactions: [{ id: 't1', type: 'DEPOSIT_CRYPTO', amountUsdc: 5, status: 'COMPLETED' }] } });
    expect(d?.user.withdrawalRiskTier).toBe('HIGH_RISK');
    expect(d?.transactions?.[0].amountUsdc).toBe(5);
    expect(d?.trades).toBeNull();
    // The drawer used to read `user` at the top of the answer.
    expect(readUserDetail({ success: true, user: { id: 4 } })).toBeNull();
  });
});

describe('Residency queue', () => {
  it('reads data.queue', () => {
    const r = readResidencyQueue({ success: true, data: { queue: [{ id: 5, username: 'akosua', proofOfResidencyUrl: 'https://x/bill.pdf', proofOfResidencySubmittedAt: '2026-11-20T09:00:00.000Z' }] } });
    expect(r?.rows[0].url).toBe('https://x/bill.pdf');
    expect(r?.mayHaveMore).toBe(false);
    expect(isPdf(r?.rows[0].url)).toBe(true);
  });
  it('a full page may have more', () => {
    const queue = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, username: `u${i}` }));
    expect(readResidencyQueue({ data: { queue } })?.mayHaveMore).toBe(true);
  });
  it('fails to read a bare list', () => {
    expect(readResidencyQueue({ queue: [] })).toBeNull();
  });
});

describe('Businesses', () => {
  const listBody = {
    success: true,
    businesses: [{ id: 'bp-1', bizId: 'BIZ-100000001', businessName: 'Ama Owusu Fabrics', kybStatus: 'VERIFIED', isSuspended: false, totalEscrows: 4, totalVolume: 320.75, owner: { id: 7, username: 'amaowusu' } }],
    total: 31, page: 1, pagination: { page: 1, limit: 20, total: 31, totalPages: 2 },
  };
  it('reads a page with its total and volume in USDC', () => {
    const p = readBusinessesPage(listBody);
    expect(p?.total).toBe(31);
    expect(p?.totalPages).toBe(2);
    expect(p?.rows[0].totalVolumeUsdc).toBe(320.75);
  });
  it('reads a count from a limit=1 answer', () => {
    expect(readBusinessCount({ ...listBody, total: 12 })).toBe(12);
    expect(readBusinessCount({ success: true })).toBeNull();
  });
  it('finds the exact BIZ id, says when it is not there, and when it cannot tell', () => {
    expect(findBusinessRow(listBody, 'BIZ-100000001')?.row?.id).toBe('bp-1');
    expect(findBusinessRow(listBody, 'BIZ-1')).toEqual({ row: null });
    expect(findBusinessRow({ success: false }, 'BIZ-1')).toBeNull();
  });
  it('reads the admin profile', () => {
    const p = readBusinessProfile({
      success: true,
      business: {
        id: 'bp-1', bizId: 'BIZ-100000001', businessName: 'Ama Owusu Fabrics', category: 'RETAIL', totalVolume: 320.75,
        user: { id: 7, username: 'amaowusu' }, locations: [{ id: 'l1', label: 'Makola', city: 'Accra' }],
        products: [{ id: 'p1', name: 'Kente stole', priceUsdc: 18 }], _count: { followers: 12, reviews: 3 },
      },
    });
    expect(p?.products[0].priceUsdc).toBe(18);
    expect(p?.counts.followers).toBe(12);
    expect(p?.counts.adPosts).toBeNull();
    expect(readBusinessProfile({ success: true, data: {} })).toBeNull();
  });
  it('reads an operations list under its key or not at all', () => {
    expect(readOpsList({ rooms: [1] }, 'rooms')).toEqual([1]);
    expect(readOpsList({ success: true }, 'rooms')).toBeNull();
  });
});

describe('Storefronts', () => {
  it('reads published storefronts, totals and event counts', () => {
    const s = readStorefrontsPage({
      success: true,
      data: {
        storefronts: [{ id: 'l1', publishedAt: '2026-11-02T00:00:00.000Z', businessProfile: { id: 'bp-1', businessName: 'Ama Owusu Fabrics', storefrontDisabled: true }, theme: { id: 't', name: 'Kente', key: 'kente' } }],
        pagination: { page: 1, limit: 20, total: 1, pages: 1 },
        analytics: [{ eventType: 'PAGE_VIEW', _count: 140 }],
      },
    });
    expect(s?.rows[0].disabled).toBe(true);
    expect(s?.rows[0].theme).toBe('Kente');
    expect(s?.analytics).toEqual([{ eventType: 'PAGE_VIEW', count: 140 }]);
    expect(readStorefrontsPage({ success: true, storefronts: [] })).toBeNull();
  });
  it('reads media and version history', () => {
    const m = readStorefrontMedia({ data: { businessName: 'A', media: [{ url: 'https://x/v.mp4', widgetType: 'hero', source: 'tile_video' }] } });
    expect(m?.media[0].isVideo).toBe(true);
    expect(readStorefrontHistory({ success: true, data: [{ id: 'v1', version: 3 }] })).toEqual([{ id: 'v1', version: 3, publishedAt: null, createdAt: null }]);
    expect(readStorefrontHistory({ success: true, versions: [] })).toBeNull();
  });
});
