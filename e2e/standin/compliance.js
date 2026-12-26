// e2e/standin/compliance.js
// =============================================================================
// A stand-in for the routes the compliance and merchant pages ask for:
// Business KYB, Users & KYC (and a person's drawer), Residency Queue,
// Businesses, a business, Storefronts. Test infrastructure only.
//
// It answers as the backend at main does (fa2312d): the same envelopes, the
// same refusals, the same faults. Where the backend is broken it is broken
// here too, so the pages' honest states can be looked at:
//   GET /api/admin/users/:id/detail          500 (selects fields the models lack)
//   GET /api/storefront/me/history           400 (includes a relation the model lacks)
//   GET /api/admin/businesses/:bizId/…       404 (no such admin routes)
// `?fixed=user-detail,storefront-history` answers those two as they were
// meant to, to look at the pages when the server is mended.
// `?empty=1` (or who.empty) starts every queue and list empty.
// `?fail=<feed>` turns a feed into a 500 (serve.js): kyb, businesses,
// biz-count, business, users, user-detail, kyc, vendor-apps, trade-accounts,
// residency, storefronts, storefront-media, storefront-history.
//
// Rights: `who.permissions` is the acting admin's permission list. Not a list
// means a legacy full ADMIN (holds everything, as the server treats one);
// '*' holds everything; otherwise each guarded route refuses what is not
// listed, with the server's 403 body. who.isAdmin === false is refused by
// every admin route.
//
// One thing it cannot do: serve.js does not pass request headers, so the
// credit route cannot refuse a missing Idempotency-Key here (the server does).
// =============================================================================

import { PEOPLE, PLACES, broken, daysAgo, hoursAgo, invalid, notFound, ok, pick } from './kit.js';

const uuid = (prefix, n) => `${prefix}000000-0000-4000-8000-${String(n).padStart(12, '0')}`.slice(-36);
const bizIdOf = (n) => `BIZ-${String(100000000 + n * 7919).slice(0, 9)}`;
const handle = (name, n) => `${name.toLowerCase().replace(/[^a-z]+/g, '')}${n}`;
const queryOf = (url) => new URL(url, 'http://standin.local').searchParams;

/** A small picture standing for a document, so nothing leaves the page. */
function docImage(title, colour) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300" viewBox="0 0 480 300">`
    + `<rect width="480" height="300" rx="18" fill="${colour}"/>`
    + `<rect x="28" y="28" width="120" height="150" rx="10" fill="white" opacity="0.55"/>`
    + `<rect x="172" y="52" width="250" height="16" rx="8" fill="white" opacity="0.7"/>`
    + `<rect x="172" y="88" width="200" height="12" rx="6" fill="white" opacity="0.55"/>`
    + `<rect x="172" y="116" width="220" height="12" rx="6" fill="white" opacity="0.55"/>`
    + `<text x="28" y="250" font-family="sans-serif" font-size="22" fill="black" opacity="0.7">${title}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
/** A drawn face, standing for the picture somebody has put on their account. */
function facePicture(tint, i) {
  const skin = ['#8d5a3b', '#6b4229', '#a9714b'][i % 3];
  return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="${tint}"/><path d="M12 84c2-20 14-28 28-28s26 8 28 28z" fill="#22252b"/><circle cx="40" cy="36" r="16" fill="${skin}"/><path d="M23 34c0-14 8-20 17-20s17 6 17 20c-6-8-12-9-17-9s-11 1-17 9z" fill="#17181a"/></svg>`)}`;
}
const TINTS = ['lightsteelblue', 'burlywood', 'darkseagreen', 'thistle', 'lightsalmon', 'khaki'];

const TESTING_VERTICALS = [
  ['EAT', 'FOOD_BEVERAGE', 'Azaman Eats'], ['SHOP', 'RETAIL', 'Azaman Shop'], ['STAY', 'HOSPITALITY', 'Azaman Stay'],
  ['RIDE', 'LOGISTICS', 'Azaman Ride'], ['FUEL', 'FUEL', 'Azaman Fuel'],
];
const BUSINESS_NAMES = [
  ['Makola Fabrics', 'RETAIL'], ['Osu Chop Bar', 'FOOD_BEVERAGE'], ['Labadi Beach Lodge', 'HOSPITALITY'],
  ['Kumasi Kente House', 'RETAIL'], ['Tema Freight Movers', 'LOGISTICS'], ['Accra Code Studio', 'TECHNOLOGY'],
  ['Cape Coast Heritage Tours', 'ENTERTAINMENT'], ['Tamale Shea Collective', 'RETAIL'], ['Ho Family Pharmacy', 'HEALTH_WELLNESS'],
  ['Koforidua Bead Works', 'RETAIL'], ['Takoradi Seafood Grill', 'FOOD_BEVERAGE'], ['East Legon Suites', 'HOSPITALITY'],
  ['Adenta Learning Centre', 'EDUCATION'], ['Kasoa Shuttle Co.', 'LOGISTICS'], ['Spintex Print Shop', 'FREELANCE_SERVICES'],
  ['Airport Hills Realty', 'REAL_ESTATE'], ['Nima Waakye Joint', 'FOOD_BEVERAGE'], ['Aburi Garden Retreat', 'HOSPITALITY'],
  ['Madina Phone Repairs', 'TECHNOLOGY'], ['Dansoman Hair Studio', 'HEALTH_WELLNESS'], ['Achimota Bookstore', 'EDUCATION'],
  ['Kaneshie Grains Depot', 'RETAIL'], ['Teshie Fishing Supplies', 'RETAIL'], ['Weija Event Hire', 'ENTERTAINMENT'],
  ['Sunyani Agro Finance', 'FINANCIAL_SERVICES'], ['Winneba Craft Market', 'RETAIL'], ['Bolga Basket Weavers', 'RETAIL'],
  ['Asokwa Auto Parts', 'OTHER'],
];
const KYB_CYCLE = ['PENDING', 'VERIFIED', 'VERIFIED', 'UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED', 'VERIFIED', 'PENDING', 'UNVERIFIED'];
const DOC_TYPES = ['BUSINESS_REGISTRATION_CERT', 'DIRECTOR_ID_FRONT', 'DIRECTOR_ID_BACK', 'TAX_IDENTIFICATION', 'PROOF_OF_ADDRESS'];

function seed(empty) {
  // ── People ──
  const users = Array.from({ length: 46 }, (_, i) => {
    const name = pick(PEOPLE, i);
    const id = 1000 + i;
    const kycStatus = i < 2 || i > 42 && i < 45 ? 'PENDING' : pick(['VERIFIED', 'UNVERIFIED', 'VERIFIED', 'REJECTED', 'UNVERIFIED'], i);
    return {
      id,
      username: handle(name, i),
      displayName: i % 4 === 1 ? null : name,
      azamanId: `AZM-${String(200000000 + i * 7919).slice(0, 9)}`,
      profilePictureUrl: i % 3 === 0 ? facePicture(pick(TINTS, i), i) : null,
      email: `${handle(name, i)}@mail.example`,
      legalName: name,
      role: kycStatus === 'VERIFIED' && i % 3 === 0 ? 'VENDOR' : i === 45 ? 'ADMIN' : 'USER',
      kycStatus,
      banStatus: i === 7 ? 'BANNED_1W' : i === 19 ? 'BANNED_INDEF' : 'ACTIVE',
      banUntil: i === 7 ? daysAgo(-4) : null,
      strikeCount: i % 9 === 0 ? 2 : 0,
      tradesCompleted: (i * 7) % 61,
      completionRate: 80 + ((i * 13) % 20) + 0.5,
      availableBalance: Math.round(((i * 37.31) % 900) * 100) / 100,
      azmBalance: (i * 113) % 4000,
      vendorLevel: 'BRONZE',
      loyaltyTier: 'STANDARD',
      loginStreak: i % 6,
      lastLoginAt: i % 5 === 0 ? null : hoursAgo(i * 3 + 1),
      createdAt: daysAgo(400 - i * 8),
      withdrawalRiskTier: i === 7 ? 'HIGH_RISK' : i % 11 === 0 ? 'TRUSTED' : 'STANDARD',
      idType: 'GHANA_CARD',
      idNumber: `GHA-7${String(10000000 + i * 4111).slice(0, 8)}-${i % 10}`,
      idImageFront: docImage(`Ghana Card · ${name}`, pick(TINTS, i)),
      idImageBack: i % 2 ? docImage('Ghana Card · back', pick(TINTS, i + 2)) : null,
      proofOfResidencyStatus: i >= 10 && i < 14 ? 'PENDING_REVIEW' : 'NOT_SUBMITTED',
      proofOfResidencyUrl: i >= 10 && i < 14 ? docImage(`ECG bill · ${pick(PLACES, i)}`, pick(TINTS, i + 1)) : null,
      proofOfResidencySubmittedAt: i >= 10 && i < 14 ? daysAgo(14 - i, 9) : null,
    };
  }).filter((u, i) => !empty || i >= 44);
  if (empty) users.forEach((u) => { u.kycStatus = 'VERIFIED'; u.proofOfResidencyStatus = 'NOT_SUBMITTED'; });

  const vendorApps = empty ? [] : [3, 8].map((ui, k) => {
    const u = users.find((x) => x.id === 1000 + ui) || users[0];
    return {
      id: uuid('va', k + 1), userId: u.id, status: 'PENDING', legalName: u.legalName, dateOfBirth: '1991-04-12', country: 'GH',
      idType: 'NATIONAL_ID', idImageFront: docImage(`ID · ${u.legalName}`, pick(TINTS, k)), idImageBack: null,
      selfieWithId: docImage('Selfie with ID', pick(TINTS, k + 3)), proofOfAddress: k === 0 ? docImage('Tenancy agreement', pick(TINTS, k + 4)) : null,
      addressStreet: '12 Ring Road', addressCity: pick(PLACES, k + 1), addressRegion: k ? 'Ashanti' : 'Greater Accra', addressPostal: null,
      sourceOfFunds: k ? 'BUSINESS' : 'EMPLOYMENT', monthlyVolumeEstimate: k ? 'TIER_2' : 'TIER_1', hasPreviousExperience: k === 1,
      previousPlatforms: k ? 'Binance P2P' : null, paymentMethods: [], acceptedTerms: true, collateralAmount: 500,
      reviewedBy: null, reviewedAt: null, rejectionReason: null, adminNotes: null, createdAt: daysAgo(3 - k), updatedAt: daysAgo(3 - k),
      user: { id: u.id, username: u.username, email: u.email, kycStatus: u.kycStatus, tradesCompleted: u.tradesCompleted, createdAt: u.createdAt },
    };
  });

  const tradeAccounts = empty ? [] : [5, 12].map((ui, k) => {
    const u = users.find((x) => x.id === 1000 + ui) || users[0];
    return {
      id: uuid('ta', k + 1), userId: u.id, methodType: k ? 'BANK_TRANSFER' : 'MTN_MOMO',
      accountDetails: k ? { bankName: 'GCB Bank', accountName: u.legalName, accountNumber: '1021130045671' } : { network: 'MTN', phoneNumber: '0244 123 456', accountName: u.legalName },
      verificationScreenshot: docImage(k ? 'Bank statement' : 'MoMo statement', pick(TINTS, k + 1)),
      adminVerificationStatus: 'PENDING', riskLevel: k ? 'LOW' : 'MEDIUM', archivedAt: null, archiveReason: null,
      createdAt: daysAgo(2 - k), updatedAt: daysAgo(2 - k),
      user: { id: u.id, username: u.username, email: u.email, role: u.role },
    };
  });

  // ── Businesses ──
  const businesses = BUSINESS_NAMES.map(([businessName, category], i) => {
    const owner = users[(i * 3) % users.length];
    const kybStatus = empty ? 'VERIFIED' : KYB_CYCLE[i % KYB_CYCLE.length];
    const id = uuid('bp', i + 1);
    const docCount = kybStatus === 'UNVERIFIED' ? 0 : 2 + (i % 3);
    const documents = DOC_TYPES.slice(0, docCount).map((documentType, d) => {
      const status = kybStatus === 'VERIFIED' ? 'APPROVED'
        : kybStatus === 'REJECTED' ? (d === 0 ? 'REJECTED' : 'APPROVED')
        : d === 0 ? 'APPROVED' : 'PENDING';
      return {
        id: uuid('dc', i * 10 + d + 1), businessProfileId: id, documentType,
        documentUrl: docImage(documentType.replace(/_/g, ' ').toLowerCase(), pick(TINTS, i + d)),
        status, reviewedById: status === 'PENDING' ? null : 1,
        reviewNotes: status === 'REJECTED' ? 'The certificate is cut off at the bottom; send the whole page.' : null,
        reviewedAt: status === 'PENDING' ? null : daysAgo(5 + i),
        createdAt: daysAgo(9 + i), updatedAt: daysAgo(5 + i),
      };
    });
    const totalEscrows = (i * 11) % 47;
    return {
      id, userId: owner.id, bizId: bizIdOf(i + 1), businessName, category, subcategory: null,
      description: `${businessName} serves customers in ${pick(PLACES, i)} and nearby.`,
      website: i % 4 === 0 ? `https://${businessName.toLowerCase().replace(/[^a-z]+/g, '')}.example` : null,
      logoUrl: null, coverPhotoUrl: null, phoneNumber: `020 ${String(5550000 + i * 137).slice(0, 7)}`,
      contactEmail: `hello@${businessName.toLowerCase().replace(/[^a-z]+/g, '')}.example`,
      address: `${(i % 40) + 1} Independence Avenue`, country: 'GH',
      isVerified: kybStatus === 'VERIFIED', verifiedAt: kybStatus === 'VERIFIED' ? daysAgo(30 + i) : null, kybStatus,
      isSuspended: !empty && (i === 6 || i === 17), suspendReason: !empty && i === 6 ? 'Customer complaints about undelivered orders under review.' : !empty && i === 17 ? 'Licence lapsed.' : null,
      isFeatured: i === 1, featuredUntil: null,
      isPausedByOwner: i === 11, storefrontDisabled: i === 3, isPubliclyDiscoverable: i !== 9,
      totalEscrows, completedEscrows: Math.max(0, totalEscrows - (i % 4)),
      totalVolume: Math.round(totalEscrows * (38.5 + (i % 7) * 11.25) * 100) / 100,
      averageRating: i % 5 === 0 ? 0 : 3.6 + ((i * 7) % 14) / 10, reviewCount: i % 5 === 0 ? 0 : (i * 5) % 37 + 1,
      stakeBalance: 0, createdAt: daysAgo(360 - i * 11), updatedAt: daysAgo(20 - (i % 20)),
      documents,
      locations: [{ id: uuid('lc', i + 1), businessProfileId: id, label: 'Main shop', address: `${(i % 40) + 1} Independence Avenue`, city: pick(PLACES, i), region: null, country: 'GH', latitude: 5.6, longitude: -0.19, isPrimary: true, isActive: true }],
      products: Array.from({ length: i % 4 }, (_, p) => ({ id: uuid('pr', i * 10 + p + 1), businessProfileId: id, name: `${pick(['Classic', 'Large', 'Family', 'Special'], p)} ${category === 'FOOD_BEVERAGE' ? 'jollof' : category === 'HOSPITALITY' ? 'room night' : 'item'}`, priceUsdc: 4.5 + p * 6.25, isActive: p !== 2, totalOrders: (i + p) * 3 })),
      counts: { followers: (i * 17) % 230, adPosts: i % 6, dineInTabs: category === 'FOOD_BEVERAGE' ? 12 : 0, reservations: category === 'HOSPITALITY' ? 18 : 0, transitTrips: category === 'LOGISTICS' ? 9 : 0, showcase: i % 3, reviews: i % 5 === 0 ? 0 : (i * 5) % 37 + 1 },
    };
  });

  const storefronts = empty ? [] : businesses.filter((_, i) => i % 4 === 3 || i === 0 || i === 5).map((b, k) => ({
    id: uuid('sl', k + 1), businessProfileId: b.id, status: 'PUBLISHED', themeId: uuid('th', (k % 3) + 1), layoutJson: { tiles: [] },
    publishedAt: daysAgo(2 + k * 4), publishedBy: b.userId, createdAt: daysAgo(40 + k), updatedAt: daysAgo(2 + k * 4),
    theme: { id: uuid('th', (k % 3) + 1), name: pick(['Kente', 'Harmattan', 'Volta'], k), key: pick(['kente', 'harmattan', 'volta'], k) },
    versions: Array.from({ length: 1 + (k % 3) }, (_, v) => ({ id: uuid('sv', k * 10 + v + 1), businessProfileId: b.id, version: 1 + (k % 3) - v, themeId: uuid('th', 1), layoutJson: { tiles: [] }, publishedAt: daysAgo(2 + k * 4 + v * 9), publishedBy: b.userId, createdAt: daysAgo(2 + k * 4 + v * 9) })),
  }));

  return { users, vendorApps, tradeAccounts, businesses, storefronts };
}

/**
 * @param {URLSearchParams} q
 * @param {{ isAdmin?: boolean, permissions?: string[], role?: string, empty?: boolean }} who
 */
export function complianceStandIn(q, who = {}) {
  const fixed = new Set((q.get('fixed') || '').split(',').filter(Boolean));
  const db = seed(Boolean(who.empty || q.get('empty')));
  // As the other areas' stand-ins: no list, or an empty one, is a legacy full
  // ADMIN (the server grants that role everything); '*' holds everything.
  const list = Array.isArray(who.permissions) ? who.permissions : [];
  const full = list.length === 0 || list.includes('*');
  const role = who.role || (full ? 'ADMIN' : 'SUPPORT_ADMIN');
  const holds = (perm) => full || list.includes(perm);

  /** middleware/authMiddleware.js adminOnly */
  const admin = (fn) => (m, body, url) => (who.isAdmin === false
    ? { status: 403, body: { success: false, message: 'Access denied: Admin clearance required for this operation.' } }
    : fn(m, body, url));
  /** middleware/adminMiddleware.js isAdmin (vendor applications) */
  const isAdmin = (fn) => (m, body, url) => (who.isAdmin === false ? { status: 403, body: { message: 'Access denied. Admins only.' } } : fn(m, body, url));
  /** middleware/requireEffectivePermission.js (OR of the permissions given) */
  const needs = (perms, fn) => admin((m, body, url) => (perms.some(holds) ? fn(m, body, url) : {
    status: 403,
    body: { success: false, message: `Admin permission required: ${perms.join(' or ')}`, requiredPermissions: perms, yourRole: role },
  }));

  const userById = (id) => db.users.find((u) => u.id === Number(id));
  const bizRow = (b) => ({
    id: b.id, bizId: b.bizId, businessName: b.businessName, category: b.category, logoUrl: b.logoUrl, kybStatus: b.kybStatus, isVerified: b.isVerified, isSuspended: b.isSuspended,
    suspendReason: b.suspendReason, totalEscrows: b.totalEscrows, completedEscrows: b.completedEscrows, totalVolume: b.totalVolume,
    isTesting: b.isTesting === true, createdAt: b.createdAt, owner: (({ id, username, email }) => ({ id, username, email }))(userById(b.userId) || db.users[0]),
  });
  const profileRow = (b) => {
    const { documents, locations, products, counts, ...rest } = b;
    return rest;
  };

  const routes = [
    // ── Business KYB ──────────────────────────────────────────────────────────
    {
      // routes/paperRoutes.js: the signed address of one paper, for five minutes. The page takes
      // web addresses only, so a picture of this site stands for the paper.
      verb: 'GET', pattern: /^\/api\/papers\/link$/, feed: 'papers',
      answer: () => ok({ success: true, url: `${location.origin}/azaman-logo.png`, kind: 'image', expiresAt: new Date(Date.now() + 300000).toISOString(), outside: false }),
    },
    {
      verb: 'GET', pattern: /^\/api\/admin\/business-kyb$/, feed: 'kyb',
      answer: needs(['users.view'], (_m, _b, url) => {
        const p = queryOf(url);
        const status = p.get('status') || 'PENDING';
        if (!['UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED'].includes(status)) {
          return invalid(`\nInvalid \`prisma.businessProfile.findMany()\` invocation:\n\nInvalid value for argument \`kybStatus\`. Expected KybStatus.`);
        }
        const take = Math.min(Math.max(parseInt(p.get('limit'), 10) || 20, 1), 50);
        let rows = db.businesses.filter((b) => b.kybStatus === status).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
        const cursor = p.get('cursor');
        if (cursor) rows = rows.slice(rows.findIndex((b) => b.id === cursor) + 1);
        const page = rows.slice(0, take);
        const hasMore = rows.length > take;
        return ok({
          success: true,
          businesses: page.map((b) => ({ ...profileRow(b), verificationDocuments: b.documents, user: (({ id, username, email }) => ({ id, username, email }))(userById(b.userId) || db.users[0]) })),
          hasMore, nextCursor: hasMore ? page[page.length - 1].id : null,
        });
      }),
    },
    {
      verb: 'POST', pattern: /^\/api\/admin\/business-kyb\/([^/]+)\/review$/, feed: null,
      answer: needs(['users.kyc_approve'], (m, body) => {
        if (body.status !== 'APPROVED' && body.status !== 'REJECTED') return invalid('status must be APPROVED or REJECTED.');
        const doc = db.businesses.flatMap((b) => b.documents).find((d) => d.id === m[1]);
        if (!doc) return notFound('Document not found.');
        Object.assign(doc, { status: body.status, reviewedById: 1, reviewNotes: body.reviewNotes ? String(body.reviewNotes).slice(0, 500) : null, reviewedAt: new Date().toISOString() });
        return ok({ success: true, document: doc });
      }),
    },
    {
      verb: 'POST', pattern: /^\/api\/admin\/business-kyb\/([^/]+)\/approve$/, feed: null,
      answer: needs(['users.kyc_approve'], (m, body) => {
        const b = db.businesses.find((x) => x.bizId === decodeURIComponent(m[1]));
        if (!b) return notFound('Business not found.');
        const unresolved = b.documents.filter((d) => d.status === 'PENDING' || d.status === 'REJECTED');
        if (unresolved.length) {
          return invalid('All documents must be APPROVED before the business can be verified.', { unresolved: unresolved.map((d) => ({ documentType: d.documentType, status: d.status })) });
        }
        if (b.documents.length === 0 && String(body?.reason || '').trim().length < 10) return invalid('This business sent no papers. Write why it can be verified without them.', { code: 'REASON_NEEDED' });
        Object.assign(b, { kybStatus: 'VERIFIED', isVerified: true, verifiedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
        return ok({ success: true, business: profileRow(b) });
      }),
    },
    {
      verb: 'POST', pattern: /^\/api\/admin\/business-kyb\/([^/]+)\/reject$/, feed: null,
      answer: needs(['users.kyc_reject'], (m, body) => {
        if (!body.reason || String(body.reason).trim().length === 0) return invalid('reason is required.');
        const b = db.businesses.find((x) => x.bizId === decodeURIComponent(m[1]));
        if (!b) return notFound('Business not found.');
        const takenBack = b.kybStatus === 'VERIFIED';
        b.kybStatus = 'REJECTED';
        b.isVerified = false;
        b.updatedAt = new Date().toISOString();
        b.documents.forEach((d) => { if (d.status === 'PENDING') d.status = 'REJECTED'; });
        return ok({ success: true, takenBack });
      }),
    },

    // ── Businesses ────────────────────────────────────────────────────────────
    {
      verb: 'GET', pattern: /^\/api\/admin\/businesses$/, feed: 'businesses',
      answer: admin((_m, _b, url) => {
        const p = queryOf(url);
        if (q.get('fail')?.split(',').includes('biz-count') && p.get('limit') === '1') return broken();
        const page = Math.max(parseInt(p.get('page'), 10) || 1, 1);
        const limit = Math.min(Math.max(parseInt(p.get('limit'), 10) || 20, 1), 100);
        let rows = [...db.businesses].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        if (p.get('kybStatus')) {
          const upper = String(p.get('kybStatus')).toUpperCase();
          if (!['UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED'].includes(upper)) return invalid('kybStatus must be one of: UNVERIFIED, PENDING, VERIFIED, REJECTED');
          rows = rows.filter((b) => b.kybStatus === upper);
        }
        if (p.get('category')) rows = rows.filter((b) => b.category === p.get('category').toUpperCase());
        if (p.get('testing') != null) rows = rows.filter((b) => (b.isTesting === true) === (p.get('testing') === 'true'));
        if (p.get('suspended') != null) rows = rows.filter((b) => b.isSuspended === (p.get('suspended') === 'true'));
        if (p.get('q')) {
          const needle = p.get('q').toLowerCase();
          rows = rows.filter((b) => b.businessName.toLowerCase().includes(needle) || b.bizId.toLowerCase().includes(needle) || (userById(b.userId)?.username || '').toLowerCase().includes(needle));
        }
        const total = rows.length;
        return ok({
          success: true, businesses: rows.slice((page - 1) * limit, page * limit).map(bizRow), total, page,
          pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
        });
      }),
    },
    // ── Azaman's own testing businesses ──────────────────────────────────────
    {
      verb: 'GET', pattern: /^\/api\/admin\/testing-businesses$/, feed: 'testing',
      answer: needs(['business.manage'], () => ok({
        success: true,
        verticals: TESTING_VERTICALS.map(([vertical, category, suggestedName]) => {
          const of = (down) => db.businesses.filter((b) => b.isTesting && b.category === category && b.isSuspended === down).at(-1) || null;
          return { vertical, category, suggestedName, available: true, business: of(false), takenDown: of(true) };
        }),
      })),
    },
    {
      verb: 'POST', pattern: /^\/api\/admin\/testing-businesses$/, feed: null,
      answer: needs(['business.manage'], (_m, body) => {
        const kind = TESTING_VERTICALS.find(([v]) => v === body.vertical);
        if (!kind) return invalid('vertical must be one of EAT, SHOP, STAY, RIDE, FUEL.');
        const [vertical, category, suggestedName] = kind;
        if (db.businesses.some((b) => b.isTesting && !b.isSuspended && b.category === category)) return { status: 409, body: { success: false, code: 'TESTING_BUSINESS_EXISTS', message: 'This vertical already has a testing business.' } };
        const n = db.businesses.length + 1;
        const b = {
          ...db.businesses[0], id: uuid('bp', n), bizId: bizIdOf(n), businessName: String(body.businessName || suggestedName), category, isTesting: true,
          kybStatus: 'UNVERIFIED', isVerified: false, verifiedAt: null, isSuspended: false, suspendReason: null, isFeatured: false, documents: [], products: [], locations: [],
          totalEscrows: 0, completedEscrows: 0, totalVolume: 0, averageRating: 0, reviewCount: 0, createdAt: new Date().toISOString(),
        };
        db.businesses.push(b);
        const extra = { EAT: ['tables', 'products'], SHOP: ['products'], STAY: ['rooms'], RIDE: ['trips'], FUEL: ['products'] }[vertical];
        return ok({ success: true, business: b, starter: { made: ['branch', ...extra, 'storefront'], missing: [] } });
      }),
    },
    {
      verb: 'PUT', pattern: /^\/api\/admin\/businesses\/([^/]+)\/testing$/, feed: null,
      answer: needs(['business.manage'], (m, body) => {
        const b = db.businesses.find((x) => x.bizId === decodeURIComponent(m[1]));
        if (!b) return notFound('Business not found.');
        if (body.testing && b.kybStatus === 'VERIFIED') return { status: 409, body: { success: false, code: 'BUSINESS_VERIFIED', message: 'A verified business is a real one and cannot be marked as testing.' } };
        b.isTesting = body.testing === true;
        return ok({ success: true, business: bizRow(b) });
      }),
    },
    {
      verb: 'PATCH', pattern: /^\/api\/admin\/businesses\/([^/]+)\/name$/, feed: null,
      answer: needs(['business.manage'], (m, body) => {
        const b = db.businesses.find((x) => x.bizId === decodeURIComponent(m[1]));
        if (!b) return notFound('Business not found.');
        b.businessName = String(body.businessName).trim();
        return ok({ success: true, business: bizRow(b) });
      }),
    },
    {
      verb: 'PUT', pattern: /^\/api\/admin\/businesses\/([^/]+)\/featured$/, feed: null,
      answer: needs(['business.manage'], (m, body) => {
        const b = db.businesses.find((x) => x.bizId === decodeURIComponent(m[1]));
        if (!b) return notFound('Business not found.');
        Object.assign(b, { isFeatured: body.featured === true, featuredUntil: body.featured ? body.featuredUntil ?? null : null });
        return ok({ success: true, business: { id: b.id, bizId: b.bizId, businessName: b.businessName, isFeatured: b.isFeatured, featuredUntil: b.featuredUntil, featured: b.isFeatured } });
      }),
    },
    {
      verb: 'POST', pattern: /^\/api\/admin\/businesses\/([^/]+)\/(suspend|unsuspend)$/, feed: null,
      answer: needs(['business.manage'], (m, body) => {
        const b = db.businesses.find((x) => x.bizId === decodeURIComponent(m[1]));
        if (!b) return notFound('Business not found.');
        if (m[2] === 'suspend') {
          if (b.isSuspended) return { status: 409, body: { success: false, message: 'Business is already suspended.' } };
          Object.assign(b, { isSuspended: true, suspendReason: body.reason ? String(body.reason).slice(0, 500) : null });
        } else {
          if (!b.isSuspended) return { status: 409, body: { success: false, message: 'Business is not suspended.' } };
          Object.assign(b, { isSuspended: false, suspendReason: null });
        }
        return ok({ success: true, business: { id: b.id, bizId: b.bizId, businessName: b.businessName, isSuspended: b.isSuspended, suspendReason: b.suspendReason } });
      }),
    },
    {
      verb: 'GET', pattern: /^\/api\/admin\/marketplace-businesses\/([^/]+)$/, feed: 'business',
      answer: admin((m) => {
        const b = db.businesses.find((x) => x.id === decodeURIComponent(m[1]));
        if (!b) return notFound('Business not found.');
        const u = userById(b.userId) || db.users[0];
        return ok({
          success: true,
          business: {
            ...profileRow(b), user: { id: u.id, username: u.username, email: u.email, role: u.role },
            locations: b.locations, products: b.products, penaltyPolicy: null, _count: b.counts,
          },
        });
      }),
    },

    // ── Users ─────────────────────────────────────────────────────────────────
    {
      verb: 'GET', pattern: /^\/api\/admin\/users$/, feed: 'users',
      answer: needs(['users.view'], (_m, _b, url) => {
        const p = queryOf(url);
        const page = Math.max(1, parseInt(p.get('page'), 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(p.get('limit'), 10) || 20));
        const search = (p.get('search') || '').toLowerCase();
        let rows = [...db.users].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        for (const k of ['role', 'kycStatus', 'banStatus']) if (p.get(k)) rows = rows.filter((u) => u[k] === p.get(k));
        if (search) rows = rows.filter((u) => [u.username, u.email, u.legalName, u.displayName, u.azamanId].some((s) => s && s.toLowerCase().includes(search)));
        const totalCount = rows.length;
        const users = rows.slice((page - 1) * limit, page * limit).map((u) => ({
          id: u.id, username: u.username, displayName: u.displayName, azamanId: u.azamanId, profilePictureUrl: u.profilePictureUrl,
          email: u.email, role: u.role, kycStatus: u.kycStatus, banStatus: u.banStatus, banUntil: u.banUntil,
          strikeCount: u.strikeCount, tradesCompleted: u.tradesCompleted, completionRate: u.completionRate, availableBalance: u.availableBalance,
          azmBalance: u.azmBalance, vendorLevel: u.vendorLevel, loyaltyTier: u.loyaltyTier, loginStreak: u.loginStreak, lastLoginAt: u.lastLoginAt,
          createdAt: u.createdAt, _count: { tradesAsBuyer: u.tradesCompleted, tradesAsVendor: 0, ads: 0 },
        }));
        return ok({
          success: true,
          data: { users, pagination: { page, limit, totalCount, totalPages: Math.ceil(totalCount / limit), hasNext: page * limit < totalCount, hasPrev: page > 1 } },
        });
      }),
    },
    // services/activity/read.js → GET /users/:id/activity (users.view)
    {
      verb: 'GET', pattern: /^\/api\/admin\/users\/([^/]+)\/activity$/, feed: 'user-activity',
      answer: needs(['users.view'], (m) => {
        const id = parseInt(m[1], 10);
        const u = userById(id);
        if (!u) return notFound('There is no such person.');
        const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
        const phone = { address: '198.51.100.4', device: 'Azaman (Android) Flutter' };
        const event = (n, kind, door, status, minutes, over = {}) => ({ id: String(900 - n), kind, door, status, code: null, times: 1, firstAt: ago(minutes), at: ago(minutes), ...phone, ...over });
        return ok({
          success: true, person: { id, username: u.username }, keepDays: 30, next: null,
          signedInOn: [{ ...phone, door: 'APP', lastSeenAt: ago(4) }, { address: '203.0.113.9', device: 'curl/8.4.0', door: 'APP', lastSeenAt: ago(300) }],
          made: { messages: 41, storiesUp: 1, friendRequests: 3, groups: 1, orders: 2, businesses: 0, timesReported: 0 },
          events: [
            event(1, 'DID', 'POST /api/stories', 201, 6), event(2, 'DID', 'POST /api/friends/requests', 200, 9, { times: 3 }),
            event(3, 'REFUSED', 'POST /api/withdraw', 403, 300, { address: '203.0.113.9', device: 'curl/8.4.0', times: 6 }),
            event(4, 'REFUSED', 'POST /api/auth/login', 401, 310, { times: 2 }), event(5, 'SIGN_IN', 'POST /api/auth/sso', 200, 320),
          ],
        });
      }),
    },
    {
      verb: 'GET', pattern: /^\/api\/admin\/users\/([^/]+)\/detail$/, feed: 'user-detail',
      answer: needs(['users.view'], (m) => {
        const id = parseInt(m[1], 10);
        if (Number.isNaN(id)) return invalid('Invalid user ID.');
        const u = userById(id);
        if (!u) return notFound('User not found.');
        if (!fixed.has('user-detail')) {
          // As at main: the select names Trade.amountUsdc, which the model does not have.
          return { status: 500, body: { success: false, message: '\nInvalid `readPrisma.trade.findMany()` invocation:\n\nUnknown field `amountUsdc` for select statement on model `Trade`. Available options are marked with ?.' } };
        }
        return ok({
          success: true,
          data: {
            user: {
              ...u, displayName: u.legalName, profilePictureUrl: null, cancellationAbuseCount: 0, escrowLockedBalance: 25, disputeEscrowBalance: 0,
              positiveReviews: u.tradesCompleted, negativeReviews: u.strikeCount, vendorXp: 0, isOnline: false, lastSeenAt: u.lastLoginAt,
              country: 'GH', phoneNumber: '024 555 0101', phoneVerified: true, azamanId: `AZM-${u.id}`, bio: null, totalVolumeUsdc: 0, totalProfitUsdc: 0,
              currentStreak: 0, longestStreak: 3, equippedCardSkin: 'default', onboardingCompleted: true, preferredCurrency: 'GHS',
              _count: { tradesAsBuyer: u.tradesCompleted, tradesAsVendor: 0, ads: 0, withdrawals: 1, transactions: 2, notifications: 9 },
            },
            recentTrades: [{ id: 5001, status: 'COMPLETED', createdAt: daysAgo(3) }],
            recentWithdrawals: [{ id: 701, status: 'COMPLETED', createdAt: daysAgo(6) }],
            recentTransactions: [
              { id: uuid('tx', u.id), type: 'DEPOSIT_FIAT', amountUsdc: 40, feeUsdc: 0.4, status: 'COMPLETED', createdAt: daysAgo(8), txHash: null },
              { id: uuid('tx', u.id + 1), type: 'WITHDRAWAL_FIAT', amountUsdc: 15, feeUsdc: 0.3, status: 'COMPLETED', createdAt: daysAgo(6), txHash: null },
            ],
            recentDisputes: [],
            activeAds: [],
            recentActions: [{ id: uuid('al', u.id), action: 'SET_USER_RISK_TIER', adminName: 'ops', changes: { withdrawalRiskTier: { old: 'STANDARD', new: u.withdrawalRiskTier } }, createdAt: daysAgo(20) }],
          },
        });
      }),
    },
    {
      verb: 'POST', pattern: /^\/api\/admin\/users\/([^/]+)\/ban$/, feed: null,
      answer: needs(['users.ban', 'users.unban'], (m, body) => {
        if (!['BAN_24H', 'BAN_1W', 'BAN_INDEF', 'UNBAN'].includes(body.action)) {
          return invalid(undefined, { errors: { action: ["Invalid enum value. Expected 'BAN_24H' | 'BAN_1W' | 'BAN_INDEF' | 'UNBAN'"] } });
        }
        const u = userById(m[1]);
        if (!u) return notFound('User not found.');
        const perm = body.action === 'UNBAN' ? 'users.unban' : 'users.ban';
        if (!holds(perm)) return { status: 403, body: { success: false, message: `Admin permission required: ${perm}`, yourRole: role } };
        const until = { BAN_24H: 1, BAN_1W: 7 }[body.action];
        u.banStatus = { BAN_24H: 'BANNED_24H', BAN_1W: 'BANNED_1W', BAN_INDEF: 'BANNED_INDEF', UNBAN: 'ACTIVE' }[body.action];
        u.banUntil = until ? new Date(Date.now() + until * 86_400_000).toISOString() : null;
        return ok({
          success: true,
          message: body.action === 'UNBAN' ? `User ${u.username} has been unbanned.` : `User ${u.username} has been banned (${body.action}).`,
          data: { userId: u.id, banStatus: u.banStatus, banUntil: u.banUntil },
        });
      }),
    },
    {
      verb: 'POST', pattern: /^\/api\/admin\/users\/([^/]+)\/role$/, feed: null,
      answer: needs(['users.role_change'], (m, body) => {
        if (!['USER', 'VENDOR', 'ADMIN'].includes(body.role)) return invalid('role must be one of: USER, VENDOR, ADMIN');
        const u = userById(m[1]);
        if (!u) return notFound('User not found.');
        const previousRole = u.role;
        u.role = body.role;
        return ok({ success: true, message: `User ${u.username} role changed to ${body.role}.`, data: { userId: u.id, previousRole, newRole: body.role } });
      }),
    },
    {
      verb: 'POST', pattern: /^\/api\/admin\/users\/([^/]+)\/risk-tier$/, feed: null,
      answer: needs(['users.risk_tier'], (m, body) => {
        if (!['STANDARD', 'TRUSTED', 'HIGH_RISK'].includes(body.tier)) return invalid('tier must be one of: STANDARD, TRUSTED, HIGH_RISK');
        const u = userById(m[1]);
        if (!u) return notFound('User not found.');
        const old = u.withdrawalRiskTier;
        if (old === body.tier) return ok({ success: true, message: `User already has risk tier ${body.tier}.`, user: { id: u.id, withdrawalRiskTier: body.tier } });
        u.withdrawalRiskTier = body.tier;
        return ok({ success: true, message: `User ${u.username} risk tier changed: ${old} → ${body.tier}`, user: { id: u.id, username: u.username, withdrawalRiskTier: body.tier } });
      }),
    },
    {
      verb: 'POST', pattern: /^\/api\/admin\/users\/([^/]+)\/credit$/, feed: null,
      answer: needs(['fees.manage'], (m, body) => {
        const amount = parseFloat(body.amount);
        if (!body.amount || Number.isNaN(amount) || amount <= 0) return invalid('amount must be a positive number.');
        const u = userById(m[1]);
        if (!u) return notFound('User not found.');
        u.availableBalance = Math.round((u.availableBalance + amount) * 100) / 100;
        return ok({ success: true, message: `Credited ${amount} USDC to ${u.username}.`, data: { userId: u.id, username: u.username, credited: amount } });
      }),
    },

    // ── KYC ───────────────────────────────────────────────────────────────────
    {
      verb: 'GET', pattern: /^\/api\/admin\/kyc\/pending$/, feed: 'kyc',
      answer: needs(['users.view'], () => {
        const rows = db.users.filter((u) => u.kycStatus === 'PENDING').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const applications = rows.slice(0, 100).map((u) => ({
          id: u.id, username: u.username, email: u.email, legalName: u.legalName, idType: u.idType, idNumber: u.idNumber,
          idImageFront: u.idImageFront, idImageBack: u.idImageBack, kycStatus: u.kycStatus, createdAt: u.createdAt,
        }));
        const hasMore = applications.length === 100;
        return ok({ success: true, applications, pagination: { nextCursor: hasMore ? applications[99].id : null, hasMore, limit: 100, page: 1, total: rows.length } });
      }),
    },
    {
      verb: 'POST', pattern: /^\/api\/admin\/kyc\/(approve|reject)$/, feed: null,
      answer: (m, body, url) => needs([m[1] === 'approve' ? 'users.kyc_approve' : 'users.kyc_reject'], () => {
        const userId = Number(body.userId);
        if (!Number.isInteger(userId) || userId <= 0) return invalid(undefined, { errors: { userId: [body.userId == null ? 'Required' : 'userId must be a positive integer'] } });
        const u = userById(userId);
        if (!u) return notFound('User not found.');
        if (u.kycStatus !== 'PENDING') return invalid('User is not pending KYC review.');
        if (m[1] === 'approve') { u.kycStatus = 'VERIFIED'; u.role = 'VENDOR'; return ok({ success: true, message: 'KYC approved. User promoted to Vendor.' }); }
        u.kycStatus = 'REJECTED';
        return ok({ success: true, message: 'KYC rejected.' });
      })(m, body, url),
    },

    // ── Vendor applications ───────────────────────────────────────────────────
    {
      verb: 'GET', pattern: /^\/api\/vendor\/applications$/, feed: 'vendor-apps',
      answer: isAdmin((_m, _b, url) => {
        const p = queryOf(url);
        const page = parseInt(p.get('page'), 10) || 1;
        const limit = parseInt(p.get('limit'), 10) || 20;
        const rows = db.vendorApps.filter((a) => !p.get('status') || a.status === p.get('status'));
        return ok({ success: true, applications: rows.slice((page - 1) * limit, page * limit), pagination: { total: rows.length, page, limit, pages: Math.ceil(rows.length / limit) } });
      }),
    },
    {
      verb: 'POST', pattern: /^\/api\/vendor\/applications\/([^/]+)\/review$/, feed: null,
      answer: isAdmin((m, body) => {
        if (!['APPROVED', 'REJECTED'].includes(body.decision)) return invalid('Decision must be APPROVED or REJECTED.');
        const a = db.vendorApps.find((x) => x.id === m[1]);
        if (!a) return notFound('Application not found.');
        if (a.status === 'APPROVED' || a.status === 'REJECTED') return invalid(`Application already ${a.status.toLowerCase()}.`);
        Object.assign(a, { status: body.decision, reviewedBy: 1, reviewedAt: new Date().toISOString(), rejectionReason: body.decision === 'REJECTED' ? (body.reason || 'Application did not meet requirements.') : null });
        if (body.decision === 'APPROVED') { const u = userById(a.userId); if (u) u.role = 'VENDOR'; }
        return ok({ success: true, message: `Application ${body.decision === 'APPROVED' ? 'approved' : 'rejected'} successfully.`, application: a });
      }),
    },

    // ── Trade accounts ────────────────────────────────────────────────────────
    {
      verb: 'GET', pattern: /^\/api\/admin\/trade-accounts\/pending$/, feed: 'trade-accounts',
      answer: needs(['trades.view'], () => ok({ success: true, accounts: db.tradeAccounts.filter((a) => a.adminVerificationStatus === 'PENDING' && !a.archivedAt) })),
    },
    {
      verb: 'POST', pattern: /^\/api\/admin\/trade-accounts\/([^/]+)\/(approve|reject)$/, feed: null,
      answer: needs(['trades.account_approve'], (m) => {
        const a = db.tradeAccounts.find((x) => x.id === m[1]);
        if (!a) return notFound('Trade account not found.');
        a.adminVerificationStatus = m[2] === 'approve' ? 'APPROVED' : 'REJECTED';
        return ok({ success: true, message: m[2] === 'approve' ? 'Trade account approved.' : 'Trade account rejected.' });
      }),
    },

    // ── Residency ─────────────────────────────────────────────────────────────
    {
      verb: 'GET', pattern: /^\/api\/admin\/proof-of-residency\/queue$/, feed: 'residency',
      answer: admin(() => ok({
        success: true,
        data: {
          queue: db.users.filter((u) => u.proofOfResidencyStatus === 'PENDING_REVIEW')
            .sort((a, b) => a.proofOfResidencySubmittedAt.localeCompare(b.proofOfResidencySubmittedAt)).slice(0, 50)
            .map((u) => ({ id: u.id, username: u.username, email: u.email, proofOfResidencyUrl: u.proofOfResidencyUrl, proofOfResidencyStatus: u.proofOfResidencyStatus, proofOfResidencySubmittedAt: u.proofOfResidencySubmittedAt })),
        },
      })),
    },
    {
      verb: 'POST', pattern: /^\/api\/admin\/proof-of-residency\/(\d+)\/review$/, feed: null,
      answer: admin((m, body) => {
        const fail = (message, status, errorCode = 'SUSU_VALIDATION_FAILED') => ({ status, body: { success: false, message, errorCode } });
        if (!['approve', 'reject'].includes(body.decision)) return fail('decision must be "approve" or "reject".', 400);
        const u = userById(m[1]);
        if (!u) return fail('User not found.', 404);
        if (u.proofOfResidencyStatus !== 'PENDING_REVIEW') return fail(`User Proof of Residency is in ${u.proofOfResidencyStatus}, not PENDING_REVIEW.`, 409);
        if (body.decision === 'reject') {
          const reason = String(body.reason || '').trim();
          if (reason.length < 1 || reason.length > 500) return fail('Rejection reason must be 1..500 characters.', 400, 'RESIDENCY_REASON_INVALID');
          u.proofOfResidencyStatus = 'REJECTED';
        } else {
          u.proofOfResidencyStatus = 'VERIFIED';
        }
        return ok({ success: true, data: { proofOfResidencyStatus: u.proofOfResidencyStatus } });
      }),
    },

    // ── Storefronts ───────────────────────────────────────────────────────────
    {
      verb: 'GET', pattern: /^\/api\/admin\/storefront$/, feed: 'storefronts',
      answer: admin((_m, _b, url) => {
        const p = queryOf(url);
        const page = parseInt(p.get('page'), 10) || 1;
        const limit = Math.min(parseInt(p.get('limit'), 10) || 20, 100);
        const rows = [...db.storefronts].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
        return ok({
          success: true,
          data: {
            storefronts: rows.slice((page - 1) * limit, page * limit).map(({ versions, ...s }) => {
              const b = db.businesses.find((x) => x.id === s.businessProfileId);
              return { ...s, businessProfile: { id: b.id, businessName: b.businessName, category: b.category, logoUrl: b.logoUrl, storefrontDisabled: b.storefrontDisabled } };
            }),
            pagination: { page, limit, total: rows.length, pages: Math.ceil(rows.length / limit) },
            analytics: rows.length ? [
              { _count: 4182, eventType: 'storefront_view' }, { _count: 1307, eventType: 'product_tap' }, { _count: 412, eventType: 'cta_click' },
              { _count: 96, eventType: 'follow_click' }, { _count: 18, eventType: 'layout_published' },
            ] : [],
          },
        });
      }),
    },
    {
      verb: 'GET', pattern: /^\/api\/admin\/storefront\/([^/]+)\/media$/, feed: 'storefront-media',
      answer: admin((m) => {
        const b = db.businesses.find((x) => x.id === m[1]);
        const s = db.storefronts.find((x) => x.businessProfileId === m[1]);
        const media = b ? [
          { url: docImage(`${b.businessName} · hero`, pick(TINTS, 1)), widgetType: 'hero_banner', tileId: 'tile-1', source: 'tile_image' },
          { url: docImage('Gallery photo', pick(TINTS, 2)), widgetType: 'gallery', tileId: 'tile-2', source: 'tile_media' },
        ] : [];
        return ok({ success: true, data: { businessName: b?.businessName || 'Unknown', media, publishedAt: s?.publishedAt || null } });
      }),
    },
    {
      verb: 'PATCH', pattern: /^\/api\/admin\/storefront\/([^/]+)\/(disable|enable)$/, feed: null,
      answer: admin((m) => {
        const b = db.businesses.find((x) => x.id === m[1]);
        // wrap() answers a Prisma failure as 400 with its message.
        if (!b) return invalid('\nInvalid `prisma.businessProfile.update()` invocation:\n\nAn operation failed because it depends on one or more records that were required but not found. Record to update not found.');
        b.storefrontDisabled = m[2] === 'disable';
        return ok({ success: true, message: m[2] === 'disable' ? 'Storefront disabled.' : 'Storefront enabled.' });
      }),
    },
    {
      verb: 'GET', pattern: /^\/api\/storefront\/me\/history$/, feed: 'storefront-history',
      // protectActive + requirePermission('storefront.manage'), the admin acting
      // for the business named in x-admin-business-id (which serve.js does not
      // pass on, so every storefront's versions are offered here together).
      answer: admin(() => {
        if (!fixed.has('storefront-history')) {
          return invalid('\nInvalid `prisma.businessStorefrontLayoutVersion.findMany()` invocation:\n\nUnknown field `theme` for include statement on model `BusinessStorefrontLayoutVersion`.');
        }
        return ok({ success: true, data: db.storefronts.flatMap((s) => s.versions) });
      }),
    },
    {
      verb: 'POST', pattern: /^\/api\/admin\/storefront\/([^/]+)\/revert\/([^/]+)$/, feed: null,
      answer: admin((m) => {
        const s = db.storefronts.find((x) => x.businessProfileId === m[1]);
        const v = s?.versions.find((x) => x.id === m[2]);
        if (!v) return invalid('Version not found.');
        return ok({ success: true, message: 'Storefront layout force-reverted by admin.', data: { id: uuid('dr', 1), businessProfileId: m[1], status: 'DRAFT', themeId: v.themeId, layoutJson: v.layoutJson } });
      }),
    },
  ];

  return { routes, users: db.users };
}
